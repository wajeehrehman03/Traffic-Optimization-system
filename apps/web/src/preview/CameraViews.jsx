import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase.js";
import LivePreview from "./LivePreview.jsx";

export function useIntersectionCameras(intersectionId) {
  const [cameras, setCameras] = useState([]);
  useEffect(() => {
    if (!intersectionId) return undefined;
    const q = query(collection(db, "cameras"), where("intersectionId", "==", intersectionId));
    return onSnapshot(q, (snap) => setCameras(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), () => setCameras([]));
  }, [intersectionId]);
  return intersectionId ? cameras : [];
}

export const isDemoCamera = (c) => c.scheme === "demo";

// Cameras of the selected intersection with an on-demand annotated live view (VD-04, staff only). Demo cameras
// (demo city) play their stock clip instead; the real camera falls back to its clip when no frames arrive.
export function CameraViewsList({ cameras }) {
  const [open, setOpen] = useState(null);
  if (!cameras.length) return <p className="text-xs text-slate-500">No cameras registered for this intersection.</p>;
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-2">
        {cameras.map((c) => (
          <li key={c.id}>
            <button onClick={() => setOpen(open === c.id ? null : c.id)} disabled={c.status !== "ACTIVE" && !c.demoVideo}
              className={`rounded-md border px-2 py-1 text-xs ${open === c.id ? "border-sky-500 text-sky-300" : "border-slate-700"} disabled:opacity-40`}>
              {open === c.id ? "Close" : isDemoCamera(c) ? "Camera view" : "Live view"} {c.approach} ({c.status})
            </button>
          </li>
        ))}
      </ul>
      {open && <LivePreview key={open} camera={cameras.find((c) => c.id === open)} />}
    </div>
  );
}

export default function CameraViews({ intersectionId }) {
  return <CameraViewsList cameras={useIntersectionCameras(intersectionId)} />;
}
