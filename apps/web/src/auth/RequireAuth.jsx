import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";

export const SLOW_AFTER_MS = 10_000;

// Shown while the session is checked; after 10 s it explains the delay and offers a retry (KAN-168: the Firebase
// session lookup can stall on a bad network, which used to leave "Loading..." on screen indefinitely).
export function SessionLoading({ slowAfterMs = SLOW_AFTER_MS }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), slowAfterMs);
    return () => clearTimeout(t);
  }, [slowAfterMs]);
  if (!slow) return <p className="p-8 text-slate-400">Loading...</p>;
  return (
    <div role="alert" className="p-8 space-y-3 text-slate-300">
      <p>Still connecting to the sign-in service. Check the network connection.</p>
      <button onClick={() => window.location.reload()} className="rounded-md border border-slate-600 px-3 py-1 text-sm">Retry</button>
    </div>
  );
}

// Protects dashboard routes: only signed-in users with a server-verified role get through.
export default function RequireAuth({ roles, children }) {
  const { profile, loading } = useAuth();
  if (loading) return <SessionLoading />;
  if (!profile) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(profile.role)) return <p className="p-8 text-red-400">You do not have access to this page.</p>;
  return children;
}
