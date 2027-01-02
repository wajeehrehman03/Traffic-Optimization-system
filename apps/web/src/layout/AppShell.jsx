import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Bell, BrainCircuit, Camera, HeartPulse, Cctv, FileBarChart2, FlaskConical, Gauge, LayoutDashboard, LogOut, Map, Menu, Settings, ShieldCheck, TrafficCone, Users, X } from "lucide-react";
import { useAuth } from "../auth/AuthContext.jsx";
import EmergencyAlerts from "../emergency/EmergencyAlerts.jsx";
import NotificationBell from "./NotificationBell.jsx";
import { Badge } from "../ui/index.jsx";
import { useSimulation } from "../pages/SimulationPage.jsx";

const ALL = ["ADMIN", "OPERATOR", "REPORTER"];
// Navigation by area; each page registers here with its roles (routes enforce the same roles).
export const NAV = [
  { group: "Operations", items: [
    { to: "/", label: "Overview", icon: LayoutDashboard, roles: ALL },
    { to: "/map", label: "City map", icon: Map, roles: ALL },
    { to: "/monitoring", label: "Camera monitoring", icon: Cctv, roles: ["ADMIN", "OPERATOR"] },
    { to: "/alerts", label: "Alerts", icon: Bell, roles: ALL },
    { to: "/signals", label: "Signal log", icon: TrafficCone, roles: ALL },
  ] },
  { group: "Analytics", items: [
    { to: "/reports", label: "Reports", icon: FileBarChart2, roles: ALL },
    { to: "/model", label: "Model performance", icon: BrainCircuit, roles: ALL },
  ] },
  { group: "Administration", items: [
    { to: "/simulation", label: "Demo Mode", icon: FlaskConical, roles: ["ADMIN", "OPERATOR"] },
    { to: "/cameras", label: "Cameras", icon: Camera, roles: ["ADMIN"] },
    { to: "/green-limits", label: "Green limits", icon: Gauge, roles: ["ADMIN"] },
    { to: "/users", label: "Users", icon: Users, roles: ["ADMIN"] },
    { to: "/health", label: "System health", icon: HeartPulse, roles: ["ADMIN"] },
    { to: "/settings", label: "Settings", icon: Settings, roles: ["ADMIN"] },
  ] },
];

const ROLE_TONE = { ADMIN: "accent", OPERATOR: "ok", REPORTER: "neutral" };

// Subtle Demo Mode marker in the header whenever the simulation engine is running or paused (KAN-196).
function DemoIndicator({ role }) {
  const sim = useSimulation();
  if (!sim || sim.status === "STOPPED") return null;
  const label = `Demo Mode · ${sim.status === "RUNNING" ? "simulated traffic" : "paused"}`;
  // Short label on phones so the header (Demo Mode, bell, role, sign out) fits in 360 px (KAN-202).
  const badge = <Badge tone="demo" dot title={label}><span className="sm:hidden">Demo</span><span className="hidden sm:inline">{label}</span></Badge>;
  return ["ADMIN", "OPERATOR"].includes(role) ? <Link to="/simulation" title="Open Demo Mode controls">{badge}</Link> : badge;
}

function Sidebar({ role, onNavigate }) {
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-4">
      {NAV.map(({ group, items }) => {
        const visible = items.filter((n) => n.roles.includes(role));
        if (!visible.length) return null;
        return (
          <div key={group}>
            <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{group}</p>
            <ul className="space-y-0.5">
              {visible.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink to={to} end onClick={onNavigate}
                    className={({ isActive }) => `flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors ${isActive
                      ? "bg-accent/10 font-medium text-accent" : "text-ink-muted hover:bg-raised hover:text-ink"}`}>
                    <Icon size={17} aria-hidden />{label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg bg-accent/15 text-accent"><ShieldCheck size={18} aria-hidden /></span>
      <div className="leading-tight">
        <p className="text-sm font-semibold">Traffic Optimization</p>
        <p className="text-[11px] text-ink-faint">Lahore control room</p>
      </div>
    </div>
  );
}

// Dashboard frame (KAN-179): fixed sidebar on large screens, drawer on small ones, header with profile and the
// emergency banner on every page.
export default function AppShell({ children }) {
  const { profile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="hidden border-r border-line bg-panel lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="border-b border-line px-4 py-4"><Brand /></div>
        <Sidebar role={profile.role} />
      </aside>

      {open && (
        <div className="fixed inset-0 z-[900] lg:hidden">
          <button aria-label="Close menu" className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="relative flex h-full w-64 flex-col border-r border-line bg-panel">
            <div className="flex items-center justify-between border-b border-line px-4 py-4">
              <Brand />
              <button onClick={() => setOpen(false)} aria-label="Close menu" className="text-ink-muted"><X size={18} /></button>
            </div>
            <Sidebar role={profile.role} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-[800] flex h-14 items-center justify-between gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <button onClick={() => setOpen(true)} aria-label="Open menu" className="rounded-lg p-1.5 text-ink-muted hover:bg-raised lg:hidden"><Menu size={20} /></button>
            <div className="lg:hidden"><Brand /></div>
          </div>
          <div className="flex items-center gap-2 text-sm sm:gap-3">
            <DemoIndicator role={profile.role} />
            <NotificationBell user={profile.email} />
            <div className="hidden text-right leading-tight sm:block">
              <p className="font-medium">{profile.displayName || profile.email}</p>
              <p className="text-xs text-ink-faint">{profile.email}</p>
            </div>
            <Badge tone={ROLE_TONE[profile.role]}>{profile.role}</Badge>
            <button onClick={signOut} aria-label="Sign out" className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2 py-1.5 text-ink-muted hover:bg-raised hover:text-ink sm:px-2.5">
              <LogOut size={15} aria-hidden /><span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <div className="px-4 pt-3 empty:hidden"><EmergencyAlerts compact /></div>
        <main className="mx-auto max-w-[1600px] p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
