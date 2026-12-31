import { BrowserRouter, Navigate, NavLink, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import MapPage from "./pages/MapPage.jsx";
import CamerasPage from "./pages/CamerasPage.jsx";
import IntersectionPage from "./pages/IntersectionPage.jsx";
import GreenLimitsPage from "./pages/GreenLimitsPage.jsx";
import SignalAuditPage from "./pages/SignalAuditPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import UsersPage from "./pages/UsersPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import AlertsPage from "./pages/AlertsPage.jsx";
import EmergencyAlerts from "./emergency/EmergencyAlerts.jsx";

const NAV = [
  { to: "/", label: "City map", roles: ["ADMIN", "OPERATOR", "REPORTER"] },
  { to: "/alerts", label: "Alerts", roles: ["ADMIN", "OPERATOR", "REPORTER"] },
  { to: "/signals", label: "Signal log", roles: ["ADMIN", "OPERATOR", "REPORTER"] },
  { to: "/reports", label: "Reports", roles: ["ADMIN", "OPERATOR", "REPORTER"] },
  { to: "/cameras", label: "Cameras", roles: ["ADMIN"] },
  { to: "/green-limits", label: "Green limits", roles: ["ADMIN"] },
  { to: "/users", label: "Users", roles: ["ADMIN"] },
  { to: "/settings", label: "Settings", roles: ["ADMIN"] },
];

function Home() {
  const { profile } = useAuth();
  return <MapPage canViewCameras={["ADMIN", "OPERATOR"].includes(profile.role)} />;
}

function Shell({ children }) {
  const { profile, signOut } = useAuth();
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between px-6 py-3 border-b border-slate-800">
        <div className="flex items-center gap-6">
          <h1 className="font-semibold">Traffic Optimization System</h1>
          <nav className="flex gap-4 text-sm">
            {NAV.filter((n) => n.roles.includes(profile.role)).map((n) => (
              <NavLink key={n.to} to={n.to} end className={({ isActive }) => (isActive ? "text-sky-400" : "text-slate-400 hover:text-slate-200")}>{n.label}</NavLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-slate-300">{profile.displayName} <span className="text-slate-500">({profile.role})</span></span>
          <button onClick={signOut} className="rounded-md border border-slate-700 px-3 py-1 hover:bg-slate-800">Sign out</button>
        </div>
      </header>
      <div className="px-4 pt-3"><EmergencyAlerts compact /></div>
      <main className="p-4">{children}</main>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><Shell><Home /></Shell></RequireAuth>} />
      <Route path="/intersections/:id" element={<RequireAuth><Shell><IntersectionPage /></Shell></RequireAuth>} />
      <Route path="/signals" element={<RequireAuth><Shell><SignalAuditPage /></Shell></RequireAuth>} />
      <Route path="/alerts" element={<RequireAuth><Shell><AlertsPage /></Shell></RequireAuth>} />
      <Route path="/reports" element={<RequireAuth><Shell><ReportsPage /></Shell></RequireAuth>} />
      <Route path="/users" element={<RequireAuth roles={["ADMIN"]}><Shell><UsersPage /></Shell></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth roles={["ADMIN"]}><Shell><SettingsPage /></Shell></RequireAuth>} />
      <Route path="/green-limits" element={<RequireAuth roles={["ADMIN"]}><Shell><GreenLimitsPage /></Shell></RequireAuth>} />
      <Route path="/cameras" element={<RequireAuth roles={["ADMIN"]}><Shell><CamerasPage /></Shell></RequireAuth>} />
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
