// Constants shared by the web dashboard and the API (Version 6.1 data model).

export const ROLES = Object.freeze(["ADMIN", "OPERATOR", "REPORTER"]);

export const VEHICLE_CLASSES = Object.freeze(["car", "motorcycle", "bus", "truck", "auto rickshaw"]);

export const EMERGENCY_CLASSES = Object.freeze(["ambulance", "fire engine", "police vehicle"]);

// Density thresholds for map colour coding (DM-01): green < 0.40 <= amber <= 0.70 < red.
export const DENSITY_THRESHOLDS = Object.freeze({ amber: 0.4, red: 0.7 });

// Four-level traffic scale used everywhere in the dashboard (map, cards, charts, badges). It refines the three
// map colours: green = normal, amber = moderate, red = heavy or severe.
export const TRAFFIC_LEVELS = Object.freeze([
  { key: "normal", label: "Normal", colour: "#22c55e", below: 0.4 },
  { key: "moderate", label: "Moderate", colour: "#eab308", below: 0.7 },
  { key: "heavy", label: "Heavy", colour: "#f97316", below: 0.85 },
  { key: "severe", label: "Severe", colour: "#ef4444", below: Infinity },
]);

export function trafficLevel(density) {
  if (typeof density !== "number" || Number.isNaN(density)) return null;
  return TRAFFIC_LEVELS.find((l) => density < l.below);
}

export function densityColour(density) {
  if (density > DENSITY_THRESHOLDS.red) return "red";
  if (density >= DENSITY_THRESHOLDS.amber) return "amber";
  return "green";
}
