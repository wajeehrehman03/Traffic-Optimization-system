import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";
import { ErrorState } from "../ui/index.jsx";

export const SLOW_AFTER_MS = 10_000;

// Shown while the session is checked; after 10 s it explains the delay and offers a retry (KAN-168: the sign-in
// session lookup can stall on a bad network, which used to leave "Loading..." on screen indefinitely).
export function SessionLoading({ slowAfterMs = SLOW_AFTER_MS }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), slowAfterMs);
    return () => clearTimeout(t);
  }, [slowAfterMs]);
  if (!slow) {
    return (
      <div className="grid min-h-screen place-items-center">
        <p className="flex items-center gap-3 text-sm text-ink-muted"><span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden />Loading...</p>
      </div>
    );
  }
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="max-w-md"><ErrorState title="Still connecting to the sign-in service" onRetry={() => window.location.reload()}>Check the network connection.</ErrorState></div>
    </div>
  );
}

// Protects dashboard routes: only signed-in users with a server-verified role get through.
export default function RequireAuth({ roles, children }) {
  const { profile, loading } = useAuth();
  if (loading) return <SessionLoading />;
  if (!profile) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(profile.role)) return <div className="p-8"><ErrorState title="You do not have access to this page." /></div>;
  return children;
}
