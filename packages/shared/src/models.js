// Amplify Data model fields shared by the API (GraphQL layer) and the dashboard (KAN-174 / KAN-176).
// Same as amplify/data/resource.ts; "j:" marks AWSJSON, "t:" marks AWSDateTime.
export const MODELS = {
  Intersection: "name area lat lng approaches j:links j:corridors active minGreenSec maxGreenSec",
  Camera: "intersectionId approach name scheme rtspHost status t:lastHeartbeat j:calibration demoVideo demoScenario t:previewRequestedUntil",
  CameraPreview: "jpeg vehicles t:capturedAt expireAt",
  TrafficState: "j:lanes j:classCounts density colour seq workerId bootId source t:capturedAt j:signal",
  TrafficSnapshot: "intersectionId t:windowEnd j:lanes j:classCounts vehicles workerId expireAt",
  HourlyAggregate: "intersectionId t:hourStart weekday hour vehicles j:classCounts sumDensity samples maxQueue source expireAt",
  DailyAggregate: "intersectionId t:date dateKey vehicles j:classCounts hourly present maxQueue hoursWithData demoHours anomalies emergencies t:builtAt expireAt",
  SignalEvent: "intersectionId seq t:ts type oldPhase newPhase source reason greenSec yellowSec allRedSec actorUid commandId workerId feed expireAt",
  SignalCommand: "intersectionId type status createdBy j:payload t:createdAt t:validUntil t:deliveredAt t:appliedAt detail expireAt",
  EmergencyEvent: "cameraId intersectionId approach laneId label confidence status j:route confirmedBy commandId t:createdAt t:routeConfirmedAt t:activatedAt t:releasedAt rejectedBy t:rejectedAt reason cancelledBy t:cancelledAt detail workerId expireAt",
  AnomalyAlert: "intersectionId intersectionName laneId cameraId type rule severity status j:details t:detectedAt t:acknowledgedAt acknowledgedBy t:resolvedAt resolvedBy note t:upgradedAt workerId feed expireAt",
  Report: "type format intersectionIds t:rangeStart t:rangeEnd requestedBy t:createdAt status rows sizeBytes durationMs storagePath expireAt",
  AuditLog: "actorUid actorRole action target j:details t:at expireAt",
  Setting: "emergencyThreshold emergencyFrames updatedBy t:updatedAt",
  Simulation: "status profile t:startedAt t:until runId seq updatedBy j:state",
  UserProfile: "email displayName role active t:revokeTime",
};

export const MODEL_FIELDS = Object.fromEntries(Object.entries(MODELS).map(([m, s]) => [m,
  s.split(" ").map((f) => ({ name: f.replace(/^[jt]:/, ""), json: f.startsWith("j:"), time: f.startsWith("t:") }))]));

// Timestamp-like value ({ toMillis, toDate }) so code written for Firestore Timestamps keeps working.
export function timestamp(value) {
  if (value == null) return null;
  const ms = typeof value === "number" ? value : Date.parse(value);
  return { toMillis: () => ms, toDate: () => new Date(ms), toISOString: () => new Date(ms).toISOString() };
}

// Stored item -> plain object: JSON fields parsed, datetimes Timestamp-like, intersections get `location`.
export function decodeItem(model, item) {
  if (!item) return null;
  const out = {};
  for (const [k, v] of Object.entries(item)) if (typeof v !== "function") out[k] = v;
  for (const f of MODEL_FIELDS[model]) {
    if (f.json && typeof out[f.name] === "string") {
      try { out[f.name] = JSON.parse(out[f.name]); } catch { /* keep the string */ }
    }
    if (f.time) out[f.name] = timestamp(out[f.name]);
  }
  if (model === "Intersection") out.location = out.lat != null && out.lng != null ? { lat: out.lat, lng: out.lng } : null;
  return out;
}
