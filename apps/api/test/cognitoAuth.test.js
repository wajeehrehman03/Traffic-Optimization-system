import { describe, expect, it } from "vitest";
import { cognitoAuth, roleFromGroups } from "../src/cognitoAuth.js";

const NOW_S = Math.floor(Date.parse("2027-01-01T06:00:00Z") / 1000);
const verifier = {
  async verify(t) {
    if (t === "expired") throw new Error("Token expired at 123");
    if (t === "bad") throw new Error("Invalid signature");
    return { sub: "u1", email: "op@tos.test", "cognito:groups": t === "multi" ? ["REPORTER", "OPERATOR"] : ["OPERATOR"], auth_time: NOW_S - 60 };
  },
};
function fakeCognito() {
  const calls = [];
  return {
    calls,
    async send(cmd) {
      const n = cmd.constructor.name;
      calls.push([n, cmd.input]);
      if (n === "AdminCreateUserCommand") {
        if (cmd.input.Username === "taken@tos.test") throw Object.assign(new Error("exists"), { name: "UsernameExistsException" });
        return { User: { Attributes: [{ Name: "sub", Value: "new-sub" }] } };
      }
      if (n === "AdminListGroupsForUserCommand") return { Groups: [{ GroupName: "REPORTER" }] };
      return {};
    },
  };
}

describe("Cognito auth adapter (KAN-175)", () => {
  it("maps a verified ID token to uid, email and role", async () => {
    const a = cognitoAuth({ userPoolId: "p", clientId: "c", verifier, cognito: fakeCognito() });
    expect(await a.verifyIdToken("ok")).toMatchObject({ uid: "u1", email: "op@tos.test", role: "OPERATOR" });
    expect((await a.verifyIdToken("multi")).role).toBe("OPERATOR");
    expect(roleFromGroups(["ADMIN", "REPORTER"])).toBe("ADMIN");
    expect(roleFromGroups(["other"])).toBeNull();
  });

  it("uses the same error codes as before (expired / invalid)", async () => {
    const a = cognitoAuth({ verifier, cognito: fakeCognito() });
    await expect(a.verifyIdToken("expired")).rejects.toMatchObject({ code: "auth/id-token-expired" });
    await expect(a.verifyIdToken("bad")).rejects.toMatchObject({ code: "auth/argument-error" });
  });

  it("revocation: a disabled profile or a token issued before revokeTime is rejected on sensitive routes", async () => {
    const profiles = { u1: { active: true, revokeTime: null } };
    const a = cognitoAuth({ verifier, cognito: fakeCognito(), getProfile: async (id) => profiles[id] });
    expect((await a.verifyIdToken("ok", true)).uid).toBe("u1");
    profiles.u1.revokeTime = new Date((NOW_S - 10) * 1000).toISOString();
    await expect(a.verifyIdToken("ok", true)).rejects.toMatchObject({ code: "auth/id-token-revoked" });
    expect((await a.verifyIdToken("ok", false)).uid).toBe("u1");
    profiles.u1 = { active: false };
    await expect(a.verifyIdToken("ok", true)).rejects.toMatchObject({ code: "auth/user-disabled" });
  });

  it("admin operations map onto the Cognito admin API", async () => {
    const cognito = fakeCognito();
    const a = cognitoAuth({ userPoolId: "pool", verifier, cognito });
    expect(await a.createUser({ email: "new@tos.test", password: "longenough1", displayName: "New" })).toEqual({ uid: "new-sub" });
    await expect(a.createUser({ email: "taken@tos.test", password: "x" })).rejects.toMatchObject({ code: "auth/email-already-exists" });
    await a.setCustomUserClaims("new-sub", { role: "OPERATOR" });
    await a.revokeRefreshTokens("new-sub");
    await a.updateUser("new-sub", { disabled: true });
    expect(cognito.calls.map(([n]) => n)).toEqual(["AdminCreateUserCommand", "AdminSetUserPasswordCommand", "AdminCreateUserCommand",
      "AdminListGroupsForUserCommand", "AdminRemoveUserFromGroupCommand", "AdminAddUserToGroupCommand", "AdminUserGlobalSignOutCommand",
      "AdminDisableUserCommand"]);
    expect(cognito.calls[1][1]).toMatchObject({ Username: "new-sub", Permanent: true });
    expect(cognito.calls[4][1]).toMatchObject({ GroupName: "REPORTER" });
  });
});
