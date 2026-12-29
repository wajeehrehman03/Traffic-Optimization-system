import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import MapPage from "./pages/MapPage.jsx";

function Shell() {
  const { profile, signOut } = useAuth();
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between px-6 py-3 border-b border-slate-800">
        <h1 className="font-semibold">Traffic Optimization System</h1>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-slate-300">{profile.displayName} <span className="text-slate-500">({profile.role})</span></span>
          <button onClick={signOut} className="rounded-md border border-slate-700 px-3 py-1 hover:bg-slate-800">Sign out</button>
        </div>
      </header>
      <main className="p-4"><MapPage /></main>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><Shell /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
