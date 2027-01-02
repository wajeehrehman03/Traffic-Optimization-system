import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { watchOne } from "../data.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { buildMapItems } from "../map/mapModel.js";
import { CameraViewsList, useIntersectionCameras } from "../preview/CameraViews.jsx";
import CameraPlayer, { useDetections } from "../camera/CameraPlayer.jsx";
import OverridePanel from "../signals/OverridePanel.jsx";
import { SignalControlPanel } from "../signals/SignalPanel.jsx";
import { ControllerComparison, SignalHistory } from "../signals/SignalInsights.jsx";
import { Badge, Card, ErrorState } from "../ui/index.jsx";

// Live intersection document and its current traffic state (two document listeners).
function useIntersection(id) {
  const [data, setData] = useState({ intersection: undefined, state: undefined, error: null });
  useEffect(() => {
    const fail = (code) => setData((d) => ({ ...d, error: code }));
    const u1 = watchOne("Intersection", id, (intersection) => setData((d) => ({ ...d, intersection })), fail);
    const u2 = watchOne("TrafficState", id, (state) => setData((d) => ({ ...d, state })), fail);
    return () => { u1(); u2(); };
  }, [id]);
  return data;
}

const CLASS_LABELS = { car: "Cars", motorcycle: "Motorcycles", bus: "Buses", truck: "Trucks", autoRickshaw: "Auto rickshaws" };
const LEVEL_TONE = { normal: "ok", moderate: "warn", heavy: "high", severe: "crit", stale: "neutral" };

// Demo camera of the junction with the AI overlay, or the live/LivePreview list for real cameras.
function JunctionCamera({ intersectionId }) {
  const cameras = useIntersectionCameras(intersectionId);
  const demo = cameras.find((c) => c.demoVideo && !/^https?:/.test(c.demoVideo));
  const detections = useDetections(demo?.demoVideo);
  if (demo) return <CameraPlayer camera={demo} detections={detections} overlay />;
  return <CameraViewsList cameras={cameras} />;
}

// PID3 - Intersection detail (DM-02, restyled with the signal control view of KAN-191): live camera, animated
// signal heads with countdown, lane counts and queues, recommended green, vehicles by type, override (staff),
// optimisation history and the measured controller comparison.
export function IntersectionView({ intersection, state, error, canViewCameras, now, cameraSlot }) {
  if (error) return <ErrorState title={`Could not load the intersection (${error}).`} />;
  if (intersection === undefined || state === undefined) return <p className="text-ink-muted">Loading...</p>;
  if (intersection === null) return <p className="text-ink-muted">Intersection not found. <Link to="/map" className="text-accent">Back to the map</Link></p>;

  const [item] = buildMapItems([intersection], { [intersection.id]: state || undefined }, now);
  const limits = { minGreenSec: intersection.minGreenSec ?? 10, maxGreenSec: intersection.maxGreenSec ?? 60 };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/map" className="text-sm text-accent">&larr; City map</Link>
          <h1 className="mt-1 text-xl font-semibold">{intersection.name} <span className="text-base font-normal text-ink-faint">{intersection.id} · {intersection.area}</span></h1>
        </div>
        <span aria-label="Congestion"><Badge tone={LEVEL_TONE[item.colour] || "neutral"} dot>{item.label}</Badge></span>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <Card title="Live camera" subtitle={canViewCameras ? "AI overlay from the project's YOLOE model" : undefined} aria-label="Live feed">
          {canViewCameras ? (cameraSlot ?? <JunctionCamera intersectionId={intersection.id} />)
            : <p className="text-sm text-ink-muted">Camera feeds are available to operators and administrators.</p>}
        </Card>
        <Card title="Signal control" subtitle={`Green limits ${limits.minGreenSec}-${limits.maxGreenSec} s`}>
          <section aria-label="Signal state"><SignalControlPanel state={state} limits={limits} now={now} /></section>
        </Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
        {canViewCameras ? <Card><OverridePanel intersection={intersection} signal={state?.signal} /></Card> : <div className="hidden xl:block" />}
        <Card title="Vehicles in view" subtitle="Current counts by type">
          <section aria-label="Intersection summary">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {Object.entries(CLASS_LABELS).map(([key, label]) => (
                <div key={key} className="flex justify-between"><dt className="text-ink-muted">{label}</dt><dd className="tabular">{state?.classCounts?.[key] ?? 0}</dd></div>
              ))}
            </dl>
          </section>
        </Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <SignalHistory intersectionId={intersection.id} />
        <ControllerComparison />
      </div>
    </div>
  );
}

export default function IntersectionPage() {
  const { id } = useParams();
  const { profile } = useAuth();
  const data = useIntersection(id);
  return <IntersectionView {...data} canViewCameras={["ADMIN", "OPERATOR"].includes(profile.role)} />;
}
