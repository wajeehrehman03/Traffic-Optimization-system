// Constants shared by the web dashboard and the API (Version 6.1 data model).

export const ROLES = Object.freeze(["ADMIN", "OPERATOR", "REPORTER"]);

export const VEHICLE_CLASSES = Object.freeze(["car", "motorcycle", "bus", "truck", "auto rickshaw"]);

export const EMERGENCY_CLASSES = Object.freeze(["ambulance", "fire engine", "police vehicle"]);

// Density thresholds for map colour coding (DM-01): green < 0.40 <= amber <= 0.70 < red.
export const DENSITY_THRESHOLDS = Object.freeze({ amber: 0.4, red: 0.7 });

export function densityColour(density) {
  if (density > DENSITY_THRESHOLDS.red) return "red";
  if (density >= DENSITY_THRESHOLDS.amber) return "amber";
  return "green";
}
