import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Activity, ShieldCheck, Siren, TrafficCone } from "lucide-react";
import { loginErrorMessage, useAuth } from "../auth/AuthContext.jsx";
import { Button, Field, inputClass } from "../ui/index.jsx";

// PID1 - Login page (DM-04): email/password sign-in through Amplify Auth (Cognito).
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
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section aria-hidden className="relative hidden overflow-hidden border-r border-line bg-panel lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-lg bg-accent/15 text-accent"><ShieldCheck size={20} /></span>
          <span className="font-semibold">Traffic Optimization System</span>
        </div>
        <div className="space-y-6">
          <h2 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">Adaptive signals, live detection and emergency priority for Lahore's intersections.</h2>
          <ul className="space-y-3 text-sm text-ink-muted">
            <li className="flex items-center gap-3"><Activity size={16} className="text-accent" />Live density from YOLOE detection on every approach</li>
            <li className="flex items-center gap-3"><TrafficCone size={16} className="text-accent" />Priority-score signal timing with operator override</li>
            <li className="flex items-center gap-3"><Siren size={16} className="text-emergency" />Emergency corridors confirmed by the operator</li>
          </ul>
        </div>
        <p className="text-xs text-ink-faint">University of Management and Technology · Final Year Project</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <form onSubmit={onSubmit} className="w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Traffic Optimization System</h1>
            <p className="mt-1 text-sm text-ink-muted">Sign in to the operations dashboard</p>
          </div>
          <Field label="Email">
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              className={`${inputClass} w-full`} placeholder="name@organisation.pk" />
          </Field>
          <Field label="Password">
            <input type="password" required autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={`${inputClass} w-full`} />
          </Field>
          {shown && (
            <p role={shown.type === "error" ? "alert" : "status"}
              className={`rounded-lg border px-3 py-2 text-sm ${shown.type === "error" ? "border-crit/40 bg-crit/5 text-crit" : "border-accent/40 bg-accent/5 text-accent"}`}>{shown.text}</p>
          )}
          <Button type="submit" variant="primary" disabled={busy} className="w-full">
            {busy ? "Signing in..." : "Sign in"}
          </Button>
          <button type="button" onClick={onReset} className="w-full text-sm text-ink-muted hover:text-ink">
            Forgot password?
          </button>
        </form>
      </section>
    </main>
  );
}
