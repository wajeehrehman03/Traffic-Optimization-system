import { useEffect, useState } from "react";
import { getOne } from "../data.js";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { PLAYBACK_RATE, useMediaUrl } from "../media.js";

export const POLL_MS = 1_000;        // preview frames exceed the AppSync subscription size, so they are polled
export const RENEW_MS = 30_000;      // renew the 60 s preview request while the component is open
export const STALE_AFTER_S = 4;      // TID10: preview age <= 4 s
export const FALLBACK_AFTER_MS = 8_000;   // real camera without frames: show its demo clip instead

export function previewAge(capturedAtMs, now) {
  return capturedAtMs ? Math.max(0, (now - capturedAtMs) / 1000) : null;
}

// Presentational part of PID3: annotated frame (boxes and labels drawn by the worker) with its age.
export function PreviewFrame({ preview, now, cameraId }) {
  const captured = preview?.capturedAt?.toMillis?.() ?? preview?.capturedAt ?? null;
  const age = previewAge(captured, now);
  return (
    <figure className="space-y-1">
      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-canvas border border-line">
        {preview?.jpeg
          ? <img src={`data:image/jpeg;base64,${preview.jpeg}`} alt={`Annotated live view of ${cameraId}`} className="h-full w-full object-contain" />
          : <p className="absolute inset-0 grid place-items-center text-sm text-ink-faint">Waiting for the camera...</p>}
      </div>
      {age !== null && (
        <figcaption className={`text-xs ${age > STALE_AFTER_S ? "text-warn" : "text-ink-muted"}`}>
          {cameraId} · {preview.vehicles ?? 0} vehicles · {age.toFixed(1)} s ago{age > STALE_AFTER_S ? " (delayed)" : ""}
        </figcaption>
      )}
    </figure>
  );
}

// Demo camera view: a looping free stock clip (Mixkit licence), clearly labelled as not a live feed. `src` is a
// storage key (signed URL fetched on demand, KAN-180) or a full URL.
export function DemoVideo({ src, cameraId, reason = "Demo video - stock footage, not a live camera feed" }) {
  const { url } = useMediaUrl(src);
  return (
    <figure className="space-y-1">
      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-canvas border border-line">
        <video src={url || undefined} autoPlay muted loop playsInline aria-label={`Demo video for ${cameraId}`} className="h-full w-full object-cover"
          onLoadedMetadata={(e) => { e.currentTarget.playbackRate = PLAYBACK_RATE; }} />
        <span className="absolute left-2 top-2 rounded bg-demo/90 text-canvas px-1.5 text-[10px] uppercase tracking-wide">Demo video</span>
      </div>
      <figcaption className="text-xs text-ink-muted">{cameraId} · {reason}</figcaption>
    </figure>
  );
}

// Camera view: demo cameras play their clip; real cameras show the annotated live preview (and their demo clip,
// if configured, when no frame has arrived after a few seconds).
export default function LivePreview({ camera }) {
  if (camera?.scheme === "demo" && camera.demoVideo) return <DemoVideo src={camera.demoVideo} cameraId={camera.id} />;
  return <LiveFrames cameraId={camera.id} fallbackVideo={camera.demoVideo} />;
}

// Requests the preview while mounted (renewing every 30 s), listens to cameraPreviews/{id} and stops on close.
export function LiveFrames({ cameraId, fallbackVideo }) {
  const { getToken } = useAuth();
  const [preview, setPreview] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState(null);
  const [opened] = useState(() => Date.now());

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
    const poll = setInterval(async () => {
      try {
        setPreview(await getOne("CameraPreview", cameraId));
      } catch {
        /* keep the last frame */
      }
    }, POLL_MS);
    const unsub = () => clearInterval(poll);
    return () => {
      clearInterval(renew);
      clearInterval(tick);
      unsub();
      request("stop");
    };
  }, [cameraId, getToken]);

  const captured = preview?.capturedAt?.toMillis?.() ?? preview?.capturedAt ?? null;
  const offline = !captured || now - captured > FALLBACK_AFTER_MS;
  if (fallbackVideo && offline && now - opened > FALLBACK_AFTER_MS) {
    return <DemoVideo src={fallbackVideo} cameraId={cameraId} reason="camera offline - showing demo video (stock footage)" />;
  }
  if (error) return <p role="alert" className="text-sm text-crit">Live view unavailable ({error}).</p>;
  return <PreviewFrame preview={preview} now={now} cameraId={cameraId} />;
}
