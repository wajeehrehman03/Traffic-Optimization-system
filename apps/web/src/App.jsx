import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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
import AppShell from "./layout/AppShell.jsx";
import ControlRoomPage from "./camera/ControlRoomPage.jsx";
import { ToastProvider } from "./ui/index.jsx";
import SimulationPage from "./pages/SimulationPage.jsx";
import HealthPage from "./pages/HealthPage.jsx";
import OverviewPage from "./pages/OverviewPage.jsx";
import ModelPerformancePage from "./pages/ModelPerformancePage.jsx";

function Home() {
  const { profile } = useAuth();
  return <MapPage canViewCameras={["ADMIN", "OPERATOR"].includes(profile.role)} />;
}

const Shell = AppShell;

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><Shell><OverviewPage /></Shell></RequireAuth>} />
      <Route path="/map" element={<RequireAuth><Shell><Home /></Shell></RequireAuth>} />
      <Route path="/intersections/:id" element={<RequireAuth><Shell><IntersectionPage /></Shell></RequireAuth>} />
      <Route path="/monitoring" element={<RequireAuth roles={["ADMIN", "OPERATOR"]}><Shell><ControlRoomPage /></Shell></RequireAuth>} />
      <Route path="/health" element={<RequireAuth roles={["ADMIN"]}><Shell><HealthPage /></Shell></RequireAuth>} />
      <Route path="/simulation" element={<RequireAuth roles={["ADMIN", "OPERATOR"]}><Shell><SimulationPage /></Shell></RequireAuth>} />
      <Route path="/signals" element={<RequireAuth><Shell><SignalAuditPage /></Shell></RequireAuth>} />
      <Route path="/alerts" element={<RequireAuth><Shell><AlertsPage /></Shell></RequireAuth>} />
      <Route path="/model" element={<RequireAuth><Shell><ModelPerformancePage /></Shell></RequireAuth>} />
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
      <ToastProvider>
        <AppRoutes />
      </ToastProvider>
    </BrowserRouter>
  );
}
