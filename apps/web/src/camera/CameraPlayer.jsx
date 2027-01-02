import { useCallback, useEffect, useRef, useState } from "react";
import { Camera as CameraIcon, Eye, EyeOff, Maximize2, Pause, Play, ZoomIn, ZoomOut } from "lucide-react";
import { detectionsKey, mediaUrl, useMediaUrl, PLAYBACK_RATE } from "../media.js";
import { watchOne } from "../data.js";
import { drawOverlay, frameAt } from "./overlay.js";

// Loads the precomputed detections that belong to a stored clip (null while loading or when none exist).
export function useDetections(videoKey) {
  const [data, setData] = useState(null);
  useEffect(() => {
    const key = detectionsKey(videoKey);
    if (!key) { setData(null); return undefined; }
    let live = true;
    fetch(mediaUrl(key)).then((r) => (r.ok ? r.json() : null)).then((d) => live && setData(d), () => live && setData(null));
    return () => { live = false; };
  }, [videoKey]);
  return data;
}

// Emergency confirmation rule from Settings (EV-03), the same one the worker applies; defaults until it loads.
export function useEmergencyRule() {
  const [rule, setRule] = useState({ threshold: 0.5, frames: 3 });
  useEffect(() => {
    try {
      return watchOne("Setting", "system", (s) => setRule({ threshold: s?.emergencyThreshold ?? 0.5, frames: s?.emergencyFrames ?? 3 }), () => {});
    } catch { return undefined; }
  }, []);
  return rule;
}

const ZOOMS = [1, 1.5, 2, 3];

// CCTV-style player for a demo camera (KAN-189/190): looping muted clip, AI overlay synced to the frame the model
// processed, play/pause, digital zoom, snapshot (video + overlay as PNG) and fullscreen. `onFrame(index)` reports
// the current frame so the analytics panel follows playback.
export default function CameraPlayer({ camera, detections, overlay = true, onToggleOverlay, onFrame, compact = false }) {
  const { url } = useMediaUrl(camera.demoVideo);
  // A camera reported OFFLINE/ERROR (worker or Demo Mode camera_failure) shows "No signal" instead of its clip, and a
  // clip that cannot be loaded shows "Video unavailable" with a retry (KAN-201).
  const offline = camera.status === "OFFLINE" || camera.status === "ERROR";
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setFailed(false), [url]);
  const wrap = useRef(null);
  const video = useRef(null);
  const canvas = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [zoom, setZoom] = useState(1);
  const lastFrame = useRef(-1);
  const emergencyRule = useEmergencyRule();

  // Redraw whenever the displayed frame changes (requestVideoFrameCallback where supported, else animation frames).
  useEffect(() => {
    const v = video.current;
    const c = canvas.current;
    if (!v || !c) return undefined;
    let handle;
    let stopped = false;
    const paint = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; lastFrame.current = -1; }
      const i = frameAt(v.currentTime, detections);
      if (i !== lastFrame.current) {
        lastFrame.current = i;
        const ctx = c.getContext("2d");
        if (ctx) {
          if (overlay && detections) drawOverlay(ctx, detections, i, w, h, { showLabels: !compact, emergencyRule });
          else ctx.clearRect(0, 0, w, h);
        }
        onFrame?.(i);
      }
    };
    const loop = () => {
      if (stopped) return;
      paint();
      handle = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    };
    lastFrame.current = -1;
    loop();
    return () => {
      stopped = true;
      if (v.cancelVideoFrameCallback && handle) v.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [detections, overlay, compact, onFrame, url, emergencyRule]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) { v.play().catch(() => {}); setPlaying(true); } else { v.pause(); setPlaying(false); }
  };

  const snapshot = useCallback(() => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const out = document.createElement("canvas");
    out.width = v.videoWidth;
    out.height = v.videoHeight;
    const ctx = out.getContext("2d");
    ctx.drawImage(v, 0, 0);
    if (overlay && detections) {
      const layer = document.createElement("canvas");
      layer.width = out.width;
      layer.height = out.height;
      drawOverlay(layer.getContext("2d"), detections, frameAt(v.currentTime, detections), out.width, out.height, { emergencyRule });
      ctx.drawImage(layer, 0, 0);
    }
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `${camera.id}-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    a.click();
  }, [camera.id, detections, overlay]);

  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen?.());

  return (
    <div ref={wrap} className="group relative aspect-video w-full overflow-hidden rounded-lg border border-line bg-black">
      <div className="absolute inset-0 origin-center transition-transform duration-200" style={{ transform: `scale(${zoom})` }}>
        {url && !offline && !failed && (
          <video key={attempt} ref={video} src={url} autoPlay muted loop playsInline aria-label={`Camera feed ${camera.id}`}
            onLoadedMetadata={(e) => { e.currentTarget.playbackRate = PLAYBACK_RATE; }} onError={() => setFailed(true)}
            className="h-full w-full object-fill" />
        )}
        <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>
      {!url && !offline && (
        <p className="absolute inset-0 grid place-items-center text-sm text-ink-faint">No video configured</p>
      )}
      {offline && (
        <div role="status" className="absolute inset-0 grid place-items-center bg-[repeating-linear-gradient(0deg,#111_0,#111_2px,#1b1b1b_2px,#1b1b1b_4px)] text-center">
          <div>
            <p className="text-sm font-semibold text-crit">No signal</p>
            {!compact && <p className="mt-1 text-xs text-ink-faint">Camera reported {camera.status.toLowerCase()} - the feed resumes when it reconnects</p>}
          </div>
        </div>
      )}
      {failed && !offline && (
        <div role="status" className="absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-sm text-ink-muted">Video unavailable</p>
            {!compact && (
              <button type="button" onClick={(e) => { e.stopPropagation(); setFailed(false); setAttempt((n) => n + 1); }}
                className="mt-2 rounded-md border border-line px-2 py-1 text-xs hover:border-ink-faint">Retry</button>
            )}
          </div>
        </div>
      )}
      <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1.5">
        <span className="rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-ink">{camera.id}</span>
        <span className="rounded bg-demo/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-canvas">Demo feed</span>
      </div>
      {!compact && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-2 pb-2 pt-6 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
          <div className="flex items-center gap-1">
            <IconButton label={playing ? "Pause" : "Play"} onClick={toggle} icon={playing ? Pause : Play} />
            <IconButton label={overlay ? "Hide AI overlay" : "Show AI overlay"} onClick={onToggleOverlay} icon={overlay ? Eye : EyeOff} active={overlay} />
          </div>
          <div className="flex items-center gap-1">
            <IconButton label="Zoom out" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])} icon={ZoomOut} disabled={zoom === 1} />
            <span className="w-9 text-center font-mono text-xs text-ink">{zoom}x</span>
            <IconButton label="Zoom in" onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])} icon={ZoomIn} disabled={zoom === ZOOMS.at(-1)} />
            <IconButton label="Snapshot" onClick={snapshot} icon={CameraIcon} />
            <IconButton label="Fullscreen" onClick={fullscreen} icon={Maximize2} />
          </div>
        </div>
      )}
    </div>
  );
}

function IconButton({ label, icon: Icon, onClick, active, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
      className={`grid size-8 place-items-center rounded-md text-ink hover:bg-white/15 disabled:opacity-40 ${active ? "text-accent" : ""}`}>
      <Icon size={16} aria-hidden />
    </button>
  );
}
