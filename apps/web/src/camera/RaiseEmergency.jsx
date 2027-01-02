import { useState } from "react";
import { Siren } from "lucide-react";
import { Link } from "react-router-dom";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { useSimulation } from "../pages/SimulationPage.jsx";
import { Button } from "../ui/index.jsx";

// KAN-207: a demo clip has no worker behind it, so a confirmed emergency detection on the screen does not reach the
// emergency pipeline by itself. Operators raise it here: the alert carries the detector's own class and confidence
// for this track and runs the normal flow (route confirmation, green corridor, release, history) as Demo Mode data.
export default function RaiseEmergency({ camera, detection }) {
  const { getToken, profile } = useAuth();
  const sim = useSimulation();
  const [sent, setSent] = useState({});                      // `${camera}:${track}` -> "sending" | "sent" | error text
  if (!detection || !["ADMIN", "OPERATOR"].includes(profile?.role)) return null;
  const key = `${camera.id}:${detection.track}`;
  const running = sim?.status === "RUNNING" || sim?.status === "PAUSED";
  const raise = async () => {
    setSent((s) => ({ ...s, [key]: "sending" }));
    try {
      await apiFetch("/simulation/scenario", { method: "POST", token: await getToken(),
        body: { type: "emergency", intersectionId: camera.intersectionId, label: detection.cls, confidence: detection.conf / 100, source: "clip" } });
      setSent((s) => ({ ...s, [key]: "sent" }));
    } catch (err) {
      setSent((s) => ({ ...s, [key]: err?.message || "failed" }));
    }
  };
  const state = sent[key];
  return (
    <div className="mt-2 rounded-lg border border-crit/40 p-3 text-xs">
      <p className="text-ink-muted">Confirmed {detection.cls} (track {detection.track}, {Math.round(detection.conf)}%) - raise it as an emergency alert for {camera.intersectionId}.</p>
      {running ? (
        <Button size="sm" variant="primary" icon={Siren} className="mt-2" disabled={state === "sending" || state === "sent"} onClick={raise}>
          {state === "sent" ? "Emergency alert raised" : state === "sending" ? "Raising..." : "Raise emergency alert"}
        </Button>
      ) : (
        <p className="mt-1 text-ink-faint">Start <Link to="/simulation" className="text-accent">Demo Mode</Link> to send demo detections to the emergency pipeline.</p>
      )}
      {state === "sent" && <p className="mt-1 text-ink-faint">Open the banner or <Link to="/alerts" className="text-accent">Alerts</Link> to choose the route.</p>}
      {state && !["sending", "sent"].includes(state) && <p role="alert" className="mt-1 text-crit">Could not raise the alert ({state}).</p>}
    </div>
  );
}
