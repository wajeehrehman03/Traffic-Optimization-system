import { useCallback, useEffect, useMemo, useState } from "react";
import { Hub } from "aws-amplify/utils";
import { fetchAuthSession, getCurrentUser, resetPassword, signIn, signOut } from "aws-amplify/auth";
import { apiFetch } from "../api.js";
import "../data.js";                                  // configures Amplify (amplify_outputs.json)
import { AuthContext } from "./AuthContext.jsx";

// Cognito error names -> the codes the login page already explains (TID2, TID5).
export function authErrorCode(err) {
  const name = err?.name || "";
  if (name === "NotAuthorizedException") return /disabled/i.test(err.message || "") ? "auth/user-disabled" : "auth/invalid-credential";
  if (name === "UserNotFoundException") return "auth/user-not-found";
  if (name === "LimitExceededException" || name === "TooManyRequestsException") return "auth/too-many-requests";
  if (name === "NetworkError" || /network/i.test(err?.message || "")) return "auth/network-request-failed";
  return err?.code || name || "unknown";
}

const idToken = async () => (await fetchAuthSession()).tokens?.idToken?.toString();

// Keeps the Amplify Auth (Cognito) session and the server-verified profile (role) in sync.
export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const u = await getCurrentUser();
      setUser({ uid: u.userId, email: u.signInDetails?.loginId || null });
      // The role comes from the backend after ID-token verification - never from the browser.
      setProfile(await apiFetch("/auth/me", { token: await idToken() }));
      setError(null);
    } catch (err) {
      setUser(null);
      setProfile(null);
      if (err?.name !== "UserUnAuthenticatedException") {
        setError(err.code || authErrorCode(err));
        await signOut().catch(() => {});
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return Hub.listen("auth", ({ payload }) => {
      if (payload.event === "signedIn") { setLoading(true); load(); }
      if (payload.event === "signedOut" || payload.event === "tokenRefresh_failure") { setUser(null); setProfile(null); }
    });
  }, [load]);

  const value = useMemo(() => ({
    user, profile, loading, error,
    signIn: async (email, password) => {
      setError(null);
      try {
        const r = await signIn({ username: email, password });
        if (r.nextStep?.signInStep && r.nextStep.signInStep !== "DONE") throw Object.assign(new Error(r.nextStep.signInStep), { code: "auth/invalid-credential" });
      } catch (err) {
        throw Object.assign(err, { code: authErrorCode(err) });
      }
    },
    signOut: () => signOut(),
    resetPassword: (email) => resetPassword({ username: email }),
    getToken: idToken,
  }), [user, profile, loading, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
