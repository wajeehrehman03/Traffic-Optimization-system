import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";

// Protects dashboard routes: only signed-in users with a server-verified role get through.
export default function RequireAuth({ roles, children }) {
  const { profile, loading } = useAuth();
  if (loading) return <p className="p-8 text-slate-400">Loading...</p>;
  if (!profile) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(profile.role)) return <p className="p-8 text-red-400">You do not have access to this page.</p>;
  return children;
}
