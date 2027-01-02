// AI overlay for prerecorded camera clips (KAN-190, VD-04). The detections come from the project's YOLOE model run
// offline on the same clip (worker/tos_worker/precompute.py); this module only maps playback time to the frame the
// model saw and draws/aggregates it. Coordinates in the file are 0..1000 of the frame size.

// Class colours (fixed across the dashboard): car blue, motorcycle yellow, bus purple, truck orange, emergency red,
// anything else (auto rickshaw) green.
export const CLASS_STYLE = {
  car: { colour: "#3b82f6", label: "Car" },
  motorcycle: { colour: "#eab308", label: "Motorcycle" },
  bus: { colour: "#a855f7", label: "Bus" },
  truck: { colour: "#f97316", label: "Truck" },
  "auto rickshaw": { colour: "#22c55e", label: "Auto rickshaw" },
  ambulance: { colour: "#ef4444", label: "Ambulance" },
  "fire engine": { colour: "#ef4444", label: "Fire engine" },
  "police vehicle": { colour: "#ef4444", label: "Police vehicle" },
};
export const EMERGENCY = new Set(["ambulance", "fire engine", "police vehicle"]);
export const GROUPS = ["car", "motorcycle", "bus", "truck", "emergency", "other"];
export const groupOf = (cls) => (EMERGENCY.has(cls) ? "emergency" : GROUPS.includes(cls) ? cls : "other");

// Playback time -> frame index of the clip (the video element loops, so wrap around).
export function frameAt(seconds, data) {
  if (!data?.frameCount) return 0;
  const i = Math.floor(seconds * data.fps + 1e-6);
  return ((i % data.frameCount) + data.frameCount) % data.frameCount;
}

// Detections of one frame as objects in pixel units of the displayed box.
export function frameDetections(data, index, width = 1000, height = 1000) {
  return (data?.frames?.[index] || []).map(([track, c, conf, x, y, w, h]) => {
    const cls = data.classes[c];
    return { track, cls, group: groupOf(cls), conf, x: (x / 1000) * width, y: (y / 1000) * height, w: (w / 1000) * width, h: (h / 1000) * height };
  });
}

// Emergency confirmation as in the worker (Algorithm 3, Settings): a track counts as an emergency vehicle only after
// `frames` consecutive frames with an emergency class at or above `threshold`. Returns track -> frame of confirmation.
const confirmCache = new WeakMap();
export function confirmedEmergencies(data, { threshold = 0.5, frames = 3 } = {}) {
  if (!data?.frames) return new Map();
  const key = `${threshold}/${frames}`;
  const cached = confirmCache.get(data);
  if (cached?.key === key) return cached.map;
  const confirmed = new Map();
  let run = new Map();
  data.frames.forEach((boxes, i) => {
    const next = new Map();
    for (const [track, c, conf] of boxes) {
      if (track < 0 || !EMERGENCY.has(data.classes[c]) || conf < threshold * 100) continue;
      const n = (run.get(track) || 0) + 1;
      next.set(track, n);
      if (n >= frames && !confirmed.has(track)) confirmed.set(track, i);
    }
    run = next;
  });
  confirmCache.set(data, { key, map: confirmed });
  return confirmed;
}

// An emergency-class box whose track is confirmed by this frame (otherwise it is only a candidate).
const isConfirmed = (confirmed, d, index) => d.group === "emergency" && confirmed.has(d.track) && confirmed.get(d.track) <= index;

// Statistics for the live analytics panel at a given frame: what is in the frame now, and what the model has seen
// from the start of the clip up to this frame (unique tracks per class, counting-line crossings).
export function statsAt(data, index, emergencyRule) {
  if (!data?.frames) return null;
  const now = frameDetections(data, index);
  const confirmed = confirmedEmergencies(data, emergencyRule);
  const seen = new Map();
  for (let i = 0; i <= index; i++) {
    for (const [track, c] of data.frames[i]) if (track >= 0 && !seen.has(track)) seen.set(track, data.classes[c]);
  }
  const perGroup = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  for (const cls of seen.values()) perGroup[groupOf(cls)] += 1;
  const crossed = (data.crossings || []).filter((x) => x.frame <= index).length;
  const elapsedMin = (index + 1) / data.fps / 60;
  return {
    inFrame: now.length,
    activeTracks: now.filter((d) => d.track >= 0).length,
    meanConfidence: now.length ? Math.round(now.reduce((a, d) => a + d.conf, 0) / now.length) : null,
    emergencyInFrame: now.some((d) => isConfirmed(confirmed, d, index)),
    // the most confident confirmed emergency box in this frame (KAN-207: raised as an alert from Camera monitoring)
    emergency: now.filter((d) => isConfirmed(confirmed, d, index)).sort((a, b) => b.conf - a.conf)[0] || null,
    emergencyCandidates: now.filter((d) => d.group === "emergency" && !isConfirmed(confirmed, d, index)).length,
    uniqueSoFar: seen.size,
    perGroup,
    crossings: crossed,
    vehiclesPerMinute: elapsedMin > 0 ? Math.round(crossed / elapsedMin) : 0,
    detectionsPerSecond: Math.round(now.length * data.fps),
  };
}

// Draws one frame's boxes, labels (class, confidence, track id), counting line and the emergency highlight.
export function drawOverlay(ctx, data, index, width, height, { showLabels = true, emergencyRule } = {}) {
  ctx.clearRect(0, 0, width, height);
  if (!data) return;
  const lineY = (data.countLineY ?? 0.62) * height;
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = "rgba(34, 184, 230, 0.8)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, lineY);
  ctx.lineTo(width, lineY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = "600 11px Inter, Segoe UI, sans-serif";
  const confirmed = confirmedEmergencies(data, emergencyRule);
  for (const d of frameDetections(data, index, width, height)) {
    const { colour } = CLASS_STYLE[d.cls] || CLASS_STYLE["auto rickshaw"];
    const candidate = d.group === "emergency" && !isConfirmed(confirmed, d, index);
    ctx.lineWidth = d.group === "emergency" && !candidate ? 3 : 2;
    ctx.strokeStyle = colour;
    if (candidate) ctx.setLineDash([4, 3]);   // unconfirmed emergency class: shown, but not treated as an emergency
    ctx.strokeRect(d.x, d.y, d.w, d.h);
    ctx.setLineDash([]);
    if (d.group === "emergency" && !candidate) {
      ctx.fillStyle = "rgba(239, 68, 68, 0.15)";
      ctx.fillRect(d.x, d.y, d.w, d.h);
    }
    if (showLabels) {
      const text = `${CLASS_STYLE[d.cls]?.label || d.cls}${candidate ? "?" : ""} ${d.conf}%${d.track >= 0 ? ` #${d.track}` : ""}`;
      const tw = ctx.measureText(text).width + 8;
      const ty = d.y > 16 ? d.y - 16 : d.y;
      ctx.fillStyle = colour;
      ctx.fillRect(d.x, ty, tw, 16);
      ctx.fillStyle = "#0a0f1a";
      ctx.fillText(text, d.x + 4, ty + 12);
    }
  }
}
