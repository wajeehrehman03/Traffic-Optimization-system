import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { buildMapItems, COLOURS } from "../map/mapModel.js";
import IntersectionSummary from "../map/IntersectionSummary.jsx";
import CameraViews from "../preview/CameraViews.jsx";
import OverridePanel from "../signals/OverridePanel.jsx";

// Live intersection document and its current traffic state (two document listeners).
function useIntersection(id) {
  const [data, setData] = useState({ intersection: undefined, state: undefined, error: null });
  useEffect(() => {
    const fail = (err) => setData((d) => ({ ...d, error: err.code || "unknown" }));
    const u1 = onSnapshot(doc(db, "intersections", id), (s) => setData((d) => ({ ...d, intersection: s.exists() ? { id, ...s.data() } : null })), fail);
    const u2 = onSnapshot(doc(db, "currentTrafficState", id), (s) => setData((d) => ({ ...d, state: s.exists() ? s.data() : null })), fail);
    return () => { u1(); u2(); };
  }, [id]);
  return data;
}

// PID3 - Intersection detail (DM-02): signal state, live counts by lane and type, annotated feed for staff.
export function IntersectionView({ intersection, state, error, canViewCameras, now }) {
  if (error) return <p role="alert" className="text-red-400">Could not load the intersection ({error}).</p>;
  if (intersection === undefined || state === undefined) return <p className="text-slate-400">Loading...</p>;
  if (intersection === null) return <p className="text-slate-400">Intersection not found. <Link to="/" className="text-sky-400">Back to the map</Link></p>;

  const [item] = buildMapItems([intersection], { [intersection.id]: state || undefined }, now);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to="/" className="text-sm text-sky-400">&larr; City map</Link>
          <h2 className="text-xl font-semibold">{intersection.name} <span className="text-slate-500 text-base">{intersection.id}</span></h2>
        </div>
        <span className="flex items-center gap-2 text-sm" aria-label="Congestion">
          <span className="h-3 w-3 rounded-full" style={{ background: item.fill }} />{item.label}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <section className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3" aria-label="Live feed">
          <h3 className="font-semibold">Live feed</h3>
          {canViewCameras ? <CameraViews intersectionId={intersection.id} />
            : <p className="text-sm text-slate-500">Camera feeds are available to operators and administrators.</p>}
        </section>
        <section className="bg-slate-900 border border-slate-800 rounded-lg p-4">
          <IntersectionSummary item={item} showName={false} now={now} />
          <p className="mt-3 text-xs text-slate-500">
            Green limits {intersection.minGreenSec ?? 10}-{intersection.maxGreenSec ?? 60} s · {COLOURS[item.colour]?.text}
          </p>
        </section>
      </div>
      {canViewCameras && (
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4">
          <OverridePanel intersection={intersection} signal={state?.signal} />
        </div>
      )}
    </div>
  );
}

export default function IntersectionPage() {
  const { id } = useParams();
  const { profile } = useAuth();
  const data = useIntersection(id);
  return <IntersectionView {...data} canViewCameras={["ADMIN", "OPERATOR"].includes(profile.role)} />;
}
