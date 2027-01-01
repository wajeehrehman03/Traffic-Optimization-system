// Amplify Auth (Cognito) adapter with the same interface the routes used with the Firebase Admin SDK (KAN-175):
// verifyIdToken, createUser, setCustomUserClaims (role -> group), revokeRefreshTokens, updateUser (disable).
// Roles come from the verified ID token's cognito:groups. Cognito cannot revoke ID tokens, so the revocation check
// compares the token's auth_time with the profile's revokeTime (set on sign-out-everywhere, role change, disable).
import { CognitoJwtVerifier } from "aws-jwt-verify";
import {
  AdminAddUserToGroupCommand, AdminCreateUserCommand, AdminDisableUserCommand, AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand, AdminSetUserPasswordCommand, AdminUserGlobalSignOutCommand, CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";

export const ROLE_ORDER = ["ADMIN", "OPERATOR", "REPORTER"];
const fail = (code, message = code) => Object.assign(new Error(message), { code });

// Highest-privilege role among the token's groups (a user should be in exactly one).
export function roleFromGroups(groups = []) {
  return ROLE_ORDER.find((r) => groups.includes(r)) || null;
}

export function cognitoAuth({ userPoolId, clientId, getProfile, verifier, cognito } = {}) {
  const jwt = verifier || CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: "id" });
  const idp = cognito || new CognitoIdentityProviderClient({});
  const send = (cmd) => idp.send(cmd);
  return {
    async verifyIdToken(token, checkRevoked = false) {
      let p;
      try {
        p = await jwt.verify(token);
      } catch (err) {
        throw fail(/expired/i.test(String(err?.message)) ? "auth/id-token-expired" : "auth/argument-error");
      }
      if (checkRevoked && getProfile) {
        const profile = await getProfile(p.sub);
        if (profile?.active === false) throw fail("auth/user-disabled");
        const revokedAt = profile?.revokeTime?.toMillis?.() ?? (profile?.revokeTime ? Date.parse(profile.revokeTime) : null);
        if (revokedAt && p.auth_time * 1000 < revokedAt) throw fail("auth/id-token-revoked");
      }
      return { uid: p.sub, email: p.email || null, role: roleFromGroups(p["cognito:groups"]), auth_time: p.auth_time };
    },

    async createUser({ email, password, displayName }) {
      let out;
      try {
        out = await send(new AdminCreateUserCommand({ UserPoolId: userPoolId, Username: email, MessageAction: "SUPPRESS",
          UserAttributes: [{ Name: "email", Value: email }, { Name: "email_verified", Value: "true" },
            ...(displayName ? [{ Name: "name", Value: displayName }] : [])] }));
      } catch (err) {
        if (err?.name === "UsernameExistsException") throw fail("auth/email-already-exists");
        throw err;
      }
      const uid = out.User.Attributes.find((a) => a.Name === "sub").Value;
      await send(new AdminSetUserPasswordCommand({ UserPoolId: userPoolId, Username: uid, Password: password, Permanent: true }));
      return { uid };
    },

    async setCustomUserClaims(uid, { role }) {
      const { Groups = [] } = await send(new AdminListGroupsForUserCommand({ UserPoolId: userPoolId, Username: uid }));
      for (const g of Groups.filter((x) => ROLE_ORDER.includes(x.GroupName) && x.GroupName !== role)) {
        await send(new AdminRemoveUserFromGroupCommand({ UserPoolId: userPoolId, Username: uid, GroupName: g.GroupName }));
      }
      if (!Groups.some((x) => x.GroupName === role)) {
        await send(new AdminAddUserToGroupCommand({ UserPoolId: userPoolId, Username: uid, GroupName: role }));
      }
    },

    async revokeRefreshTokens(uid) {
      await send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: uid }));
    },

    async updateUser(uid, { disabled }) {
      if (disabled) await send(new AdminDisableUserCommand({ UserPoolId: userPoolId, Username: uid }));
    },
  };
}
