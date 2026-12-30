import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

export const RENEW_MS = 30_000;      // renew the 60 s preview request while the component is open
export const STALE_AFTER_S = 4;      // TID10: preview age <= 4 s

export function previewAge(capturedAtMs, now) {
  return capturedAtMs ? Math.max(0, (now - capturedAtMs) / 1000) : null;
}

// Presentational part of PID3: annotated frame (boxes and labels drawn by the worker) with its age.
export function PreviewFrame({ preview, now, cameraId }) {
  const captured = preview?.capturedAt?.toMillis?.() ?? preview?.capturedAt ?? null;
  const age = previewAge(captured, now);
  return (
    <figure className="space-y-1">
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-slate-950 border border-slate-800">
        {preview?.jpeg
          ? <img src={`data:image/jpeg;base64,${preview.jpeg}`} alt={`Annotated live view of ${cameraId}`} className="h-full w-full object-contain" />
          : <p className="absolute inset-0 grid place-items-center text-sm text-slate-500">Waiting for the camera...</p>}
      </div>
      {age !== null && (
        <figcaption className={`text-xs ${age > STALE_AFTER_S ? "text-amber-300" : "text-slate-400"}`}>
          {cameraId} · {preview.vehicles ?? 0} vehicles · {age.toFixed(1)} s ago{age > STALE_AFTER_S ? " (delayed)" : ""}
        </figcaption>
      )}
    </figure>
  );
}

// Requests the preview while mounted (renewing every 30 s), listens to cameraPreviews/{id} and stops on close.
export default function LivePreview({ cameraId }) {
  const { getToken } = useAuth();
  const [preview, setPreview] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState(null);

  useEffect(() => {
    const request = async (action) => {
      try {
        await apiFetch(`/cameras/${cameraId}/preview`, { method: "POST", token: await getToken(), body: { action } });
      } catch (err) {
        if (action === "start") setError(err.code || "preview_failed");
      }
    };
    request("start");
    const renew = setInterval(() => request("start"), RENEW_MS);
    const tick = setInterval(() => setNow(Date.now()), 500);
    const unsub = onSnapshot(doc(db, "cameraPreviews", cameraId), (snap) => setPreview(snap.data() || null));
    return () => {
      clearInterval(renew);
      clearInterval(tick);
      unsub();
      request("stop");
    };
  }, [cameraId, getToken]);

  if (error) return <p role="alert" className="text-sm text-red-400">Live view unavailable ({error}).</p>;
  return <PreviewFrame preview={preview} now={now} cameraId={cameraId} />;
}
