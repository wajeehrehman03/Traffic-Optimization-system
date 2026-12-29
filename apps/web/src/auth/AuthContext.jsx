import { createContext, useContext } from "react";

// { user, profile, loading, error, signIn(email, password), signOut(), resetPassword(email), getToken() }
export const AuthContext = createContext(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

// Maps Firebase Authentication and API errors to the messages shown on the login page (TID2, TID5).
export function loginErrorMessage(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return "Invalid credentials";
    case "auth/user-disabled":
    case "account_disabled":
      return "Account disabled. Contact your administrator.";
    case "auth/too-many-requests":
      return "Too many attempts. Try again in a few minutes.";
    case "no_role":
      return "Your account has no role assigned. Contact your administrator.";
    case "auth/network-request-failed":
      return "Network error. Check your connection.";
    default:
      return "Sign-in failed. Please try again.";
  }
}
