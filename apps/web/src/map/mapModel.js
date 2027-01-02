// Pure helpers that turn Firestore documents into map markers (kept separate from Leaflet so they are testable).
import { densityColour } from "@tos/shared";

// Data older than this is shown grey: the camera/feed for that intersection has stopped reporting.
export const STALE_AFTER_MS = 90_000;   // > 2 heartbeats of the worker (30 s) and the demo feeder (60 s)

export const COLOURS = {
  green: { fill: "#22c55e", text: "Free flow" },
  amber: { fill: "#f59e0b", text: "Moderate" },
  red: { fill: "#ef4444", text: "Congested" },
  stale: { fill: "#64748b", text: "No recent data" },
};

// Epoch ms, Timestamp-like or ISO string (Amplify Data returns updatedAt as an ISO string).
const millis = (t) => (typeof t === "number" ? t : typeof t === "string" ? (Number.isNaN(Date.parse(t)) ? null : Date.parse(t)) : t?.toMillis?.() ?? null);

export function buildMapItems(intersections, states, now = Date.now()) {
  return intersections
    .filter((i) => i.location)
    .map((i) => {
      const s = states[i.id];
      const updated = millis(s?.updatedAt);
      const hasDensity = typeof s?.density === "number";
      const stale = !hasDensity || updated === null || now - updated > STALE_AFTER_MS;
      const colour = stale ? "stale" : densityColour(s.density);
      return {
        id: i.id,
        name: i.name,
        area: i.area || "Other",
        lat: i.location.lat,
        lng: i.location.lng,
        density: hasDensity ? s.density : null,
        colour,
        fill: COLOURS[colour].fill,
        label: stale ? COLOURS.stale.text : `${Math.round(s.density * 100)}% · ${COLOURS[colour].text}`,
        updatedAt: updated,
        lanes: s?.lanes || {},
        classCounts: s?.classCounts || {},
        source: s?.source || null,
        workerId: s?.workerId || null,
        signal: s?.signal || null,
      };
    })
    .sort((a, b) => (b.density ?? -1) - (a.density ?? -1));
}

// Areas present in the data, in alphabetical order (map filter, report pickers).
export function areasOf(intersections) {
  return [...new Set(intersections.map((i) => i.area || "Other"))].sort();
}
