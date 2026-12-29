import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { auth } from "../firebase.js";
import { apiFetch } from "../api.js";
import { AuthContext } from "./AuthContext.jsx";

// Keeps the Firebase session and the server-verified profile (role) in sync.
export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setUser(u);
    setProfile(null);
    if (!u) return setLoading(false);
    try {
      // The role comes from the backend after ID-token verification - never from the browser.
      setProfile(await apiFetch("/auth/me", { token: await u.getIdToken() }));
      setError(null);
    } catch (err) {
      setError(err.code || "unknown");
      await signOut(auth);
    } finally {
      setLoading(false);
    }
  }), []);

  const value = useMemo(() => ({
    user, profile, loading, error,
    signIn: async (email, password) => {
      setError(null);
      await signInWithEmailAndPassword(auth, email, password);
    },
    signOut: () => signOut(auth),
    resetPassword: (email) => sendPasswordResetEmail(auth, email),
    getToken: () => auth.currentUser?.getIdToken(),
  }), [user, profile, loading, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
