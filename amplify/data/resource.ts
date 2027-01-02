import { a, defineData, type ClientSchema } from "@aws-amplify/backend";
import { api } from "../functions/api/resource.js";
import { dailyAggregates } from "../functions/daily-aggregates/resource.js";
import { simulator } from "../functions/simulator/resource.js";

// Amplify Data (AppSync + DynamoDB) - replaces Cloud Firestore (KAN-173). One model per former collection, with
// the same document IDs and fields. The dashboard reads (and subscribes) according to the user's Cognito group;
// every write goes through the API function (IAM access is granted in backend.ts), as with the Firestore rules
// that denied all client writes. `expireAt` is epoch seconds for DynamoDB TTL (not enabled yet, see docs).
const anyRole = (allow: any) => [allow.groups(["ADMIN", "OPERATOR", "REPORTER"]).to(["read"])];
const staff = (allow: any) => [allow.groups(["ADMIN", "OPERATOR"]).to(["read"])];
const apiOnly = (allow: any) => [allow.groups(["ADMIN"]).to(["read"])];

const schema = a.schema({
  Intersection: a.model({
    id: a.id().required(),
    name: a.string().required(),
    area: a.string(),
    lat: a.float(),
    lng: a.float(),
    approaches: a.string().array(),
    links: a.json(),
    corridors: a.json(),
    active: a.boolean(),
    minGreenSec: a.integer(),
    maxGreenSec: a.integer(),
  }).authorization(anyRole),

  Camera: a.model({
    id: a.id().required(),
    intersectionId: a.string().required(),
    approach: a.string(),
    name: a.string(),
    scheme: a.string(),
    rtspHost: a.string(),
    status: a.string(),
    lastHeartbeat: a.datetime(),
    calibration: a.json(),
    demoVideo: a.string(),
    demoScenario: a.string(),                // what the demo clip shows: emergency | heavy | normal | night (KAN-205)
    previewRequestedUntil: a.datetime(),
  }).secondaryIndexes((index) => [index("intersectionId").queryField("camerasByIntersection")])
    .authorization(staff),

  CameraPreview: a.model({
    id: a.id().required(),                   // camera id
    jpeg: a.string(),
    vehicles: a.integer(),
    capturedAt: a.datetime(),
    expireAt: a.integer(),
  }).authorization(staff),

  TrafficState: a.model({
    id: a.id().required(),                   // intersection id (was currentTrafficState/{id})
    lanes: a.json(),
    classCounts: a.json(),
    density: a.float(),
    colour: a.string(),
    seq: a.integer(),
    workerId: a.string(),
    bootId: a.string(),
    source: a.string(),
    capturedAt: a.datetime(),
    signal: a.json(),
  }).authorization(anyRole),

  TrafficSnapshot: a.model({
    id: a.id().required(),
    intersectionId: a.string().required(),
    windowEnd: a.datetime(),
    lanes: a.json(),
    classCounts: a.json(),
    vehicles: a.integer(),
    workerId: a.string(),
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [index("intersectionId").sortKeys(["windowEnd"]).queryField("snapshotsByIntersection")])
    .authorization(apiOnly),

  HourlyAggregate: a.model({
    id: a.id().required(),                   // {intersectionId}_{yyyyMMddHH} (local hour)
    intersectionId: a.string().required(),
    hourStart: a.datetime().required(),
    weekday: a.integer(),
    hour: a.integer(),
    vehicles: a.integer(),
    classCounts: a.json(),
    sumDensity: a.float(),
    samples: a.integer(),
    maxQueue: a.integer(),
    source: a.string(),
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [index("intersectionId").sortKeys(["hourStart"]).queryField("hourlyByIntersection")])
    .authorization(anyRole),

  DailyAggregate: a.model({
    id: a.id().required(),                   // {intersectionId}_{yyyyMMdd}
    intersectionId: a.string().required(),
    date: a.datetime().required(),
    dateKey: a.string(),
    vehicles: a.integer(),
    classCounts: a.json(),
    hourly: a.integer().array(),
    present: a.boolean().array(),
    maxQueue: a.integer(),
    hoursWithData: a.integer(),
    demoHours: a.integer(),                  // hours built from demo data (KAN-188)
    anomalies: a.integer(),
    emergencies: a.integer(),
    builtAt: a.datetime(),
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [index("intersectionId").sortKeys(["date"]).queryField("dailyByIntersection")])
    .authorization(anyRole),

  SignalEvent: a.model({
    id: a.id().required(),
    intersectionId: a.string().required(),
    seq: a.integer(),
    ts: a.datetime().required(),
    type: a.string(),
    oldPhase: a.string(),
    newPhase: a.string(),
    source: a.string(),
    reason: a.string(),
    greenSec: a.integer(),
    yellowSec: a.integer(),
    allRedSec: a.integer(),
    actorUid: a.string(),
    commandId: a.string(),
    workerId: a.string(),
    feed: a.string(),                        // constant "all": index for the newest changes across intersections
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [
    index("intersectionId").sortKeys(["ts"]).queryField("signalEventsByIntersection"),
    index("feed").sortKeys(["ts"]).queryField("signalEventsByTime"),
  ]).authorization(anyRole),

  SignalCommand: a.model({
    id: a.id().required(),
    intersectionId: a.string().required(),
    type: a.string(),
    status: a.string(),
    createdBy: a.string(),
    payload: a.json(),
    createdAt: a.datetime(),
    validUntil: a.datetime(),
    deliveredAt: a.datetime(),
    appliedAt: a.datetime(),
    detail: a.string(),
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [index("intersectionId").sortKeys(["createdAt"]).queryField("commandsByIntersection")])
    .authorization(apiOnly),

  EmergencyEvent: a.model({
    id: a.id().required(),
    cameraId: a.string(),
    intersectionId: a.string().required(),
    approach: a.string(),
    laneId: a.string(),
    label: a.string(),
    confidence: a.float(),
    status: a.string().required(),
    route: a.json(),
    confirmedBy: a.string(),
    commandId: a.string(),
    createdAt: a.datetime().required(),
    routeConfirmedAt: a.datetime(),
    activatedAt: a.datetime(),
    releasedAt: a.datetime(),
    rejectedBy: a.string(),
    rejectedAt: a.datetime(),
    reason: a.string(),
    cancelledBy: a.string(),
    cancelledAt: a.datetime(),
    detail: a.string(),
    workerId: a.string(),
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [
    index("status").sortKeys(["createdAt"]).queryField("emergenciesByStatus"),
    index("intersectionId").sortKeys(["createdAt"]).queryField("emergenciesByIntersection"),
  ]).authorization(anyRole),

  AnomalyAlert: a.model({
    id: a.id().required(),
    intersectionId: a.string().required(),
    intersectionName: a.string(),
    laneId: a.string(),
    cameraId: a.string(),
    type: a.string().required(),
    rule: a.string(),
    severity: a.string(),
    status: a.string().required(),
    details: a.json(),
    detectedAt: a.datetime().required(),
    acknowledgedAt: a.datetime(),
    acknowledgedBy: a.string(),
    resolvedAt: a.datetime(),
    resolvedBy: a.string(),
    note: a.string(),
    upgradedAt: a.datetime(),
    workerId: a.string(),
    feed: a.string(),                        // constant "all": history across all intersections
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [
    index("status").sortKeys(["detectedAt"]).queryField("alertsByStatus"),
    index("intersectionId").sortKeys(["detectedAt"]).queryField("alertsByIntersection"),
    index("type").sortKeys(["detectedAt"]).queryField("alertsByType"),
    index("feed").sortKeys(["detectedAt"]).queryField("alertsByTime"),
  ]).authorization(anyRole),

  Report: a.model({
    id: a.id().required(),
    type: a.string(),
    format: a.string(),
    intersectionIds: a.string().array(),
    rangeStart: a.datetime(),
    rangeEnd: a.datetime(),
    requestedBy: a.string().required(),
    createdAt: a.datetime().required(),
    status: a.string(),
    rows: a.integer(),
    sizeBytes: a.integer(),
    durationMs: a.integer(),
    storagePath: a.string(),
    expireAt: a.integer(),
  }).secondaryIndexes((index) => [index("requestedBy").sortKeys(["createdAt"]).queryField("reportsByUser")])
    .authorization(apiOnly),

  AuditLog: a.model({
    id: a.id().required(),
    actorUid: a.string(),
    actorRole: a.string(),
    action: a.string(),
    target: a.string(),
    details: a.json(),
    at: a.datetime(),
    expireAt: a.integer(),
  }).authorization(apiOnly),

  Setting: a.model({
    id: a.id().required(),                   // "system"
    emergencyThreshold: a.float(),
    emergencyFrames: a.integer(),
    updatedBy: a.string(),
  }).authorization(anyRole),

  // Demo Mode / simulation engine (KAN-196): one record "demo" with the control state and the engine's model state.
  Simulation: a.model({
    id: a.id().required(),                   // "demo"
    status: a.string(),                      // RUNNING | PAUSED | STOPPED
    profile: a.string(),                     // normal | peak | heavy
    startedAt: a.datetime(),
    until: a.datetime(),
    runId: a.string(),
    seq: a.integer(),
    updatedBy: a.string(),
    state: a.json(),                         // per-intersection model, scenario effects, running corridors
  }).authorization(anyRole),

  UserProfile: a.model({
    id: a.id().required(),                   // Cognito sub
    email: a.string(),
    displayName: a.string(),
    role: a.string(),
    active: a.boolean(),
    revokeTime: a.datetime(),
  }).authorization(apiOnly),
}).authorization((allow) => [allow.resource(api), allow.resource(dailyAggregates), allow.resource(simulator)]);   // all writes: the functions (IAM)

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: { defaultAuthorizationMode: "userPool" },
});
