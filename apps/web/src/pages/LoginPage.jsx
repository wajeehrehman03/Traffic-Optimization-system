import { useState } from "react";
import { Navigate } from "react-router-dom";
import { loginErrorMessage, useAuth } from "../auth/AuthContext.jsx";

// PID1 - Login page (DM-04): email/password sign-in through Firebase Authentication.
export default function LoginPage() {
  const { profile, error, signIn, resetPassword } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  if (profile) return <Navigate to="/" replace />;
  const shown = message || (error ? { type: "error", text: loginErrorMessage(error) } : null);

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      setMessage({ type: "error", text: loginErrorMessage(err.code) });
    } finally {
      setBusy(false);
    }
  }

  async function onReset() {
    if (!email.trim()) return setMessage({ type: "error", text: "Enter your email first." });
    try {
      await resetPassword(email.trim());
    } catch {
      // Same message either way, so the page does not reveal which emails exist.
    }
    setMessage({ type: "info", text: "If the account exists, a reset email has been sent." });
  }

  return (
    <main className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-xl p-8 space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-semibold text-slate-100">Traffic Optimization System</h1>
          <p className="text-sm text-slate-400 mt-1">Sign in to the operations dashboard</p>
        </div>
        <label className="block">
          <span className="text-sm text-slate-300">Email</span>
          <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-md bg-slate-800 border border-slate-700 px-3 py-2 text-slate-100" />
        </label>
        <label className="block">
          <span className="text-sm text-slate-300">Password</span>
          <input type="password" required autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-md bg-slate-800 border border-slate-700 px-3 py-2 text-slate-100" />
        </label>
        {shown && (
          <p role={shown.type === "error" ? "alert" : "status"}
            className={shown.type === "error" ? "text-sm text-red-400" : "text-sm text-sky-300"}>{shown.text}</p>
        )}
        <button type="submit" disabled={busy}
          className="w-full rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-60 py-2 font-medium text-white">
          {busy ? "Signing in..." : "Sign in"}
        </button>
        <button type="button" onClick={onReset} className="w-full text-sm text-slate-400 hover:text-slate-200">
          Forgot password?
        </button>
      </form>
    </main>
  );
}
