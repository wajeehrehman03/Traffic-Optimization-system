// Firestore Security Rules tests (run inside the Firestore emulator: npm run test:rules).
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, Timestamp } from "firebase/firestore";

let env;
const NOW_S = Math.floor(Date.now() / 1000);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-tos-rules",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
});

afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/op1"), { role: "OPERATOR", active: true, revokeTime: null });
    await setDoc(doc(db, "users/rep1"), { role: "REPORTER", active: true, revokeTime: null });
    await setDoc(doc(db, "users/off1"), { role: "OPERATOR", active: false, revokeTime: null });
    await setDoc(doc(db, "users/rev1"), { role: "OPERATOR", active: true, revokeTime: Timestamp.fromMillis((NOW_S + 60) * 1000) });
    await setDoc(doc(db, "intersections/INT-001"), { name: "Main Blvd / Canal Rd" });
    await setDoc(doc(db, "cameras/CAM-001-N"), { intersectionId: "INT-001", rtspHost: "10.0.5.21/stream1" });
    await setDoc(doc(db, "auditLogs/a1"), { action: "TEST" });
    await setDoc(doc(db, "hourlyAggregates/INT-001_2026123015"), { vehicles: 8 });
    await setDoc(doc(db, "trafficSnapshots/s1"), { vehicles: 4 });
    await setDoc(doc(db, "cameraPreviews/CAM-001-N"), { jpeg: "abc" });
    await setDoc(doc(db, "signalEvents/e1"), { intersectionId: "INT-001", source: "ADAPTIVE" });
    await setDoc(doc(db, "emergencyEvents/x1"), { status: "PENDING_ROUTE" });
    await setDoc(doc(db, "anomalyAlerts/a1"), { status: "ACTIVE" });
    await setDoc(doc(db, "users/adm1"), { role: "ADMIN", active: true, revokeTime: null });
    await setDoc(doc(db, "dailyAggregates/INT-001_20261230"), { vehicles: 800 });
    await setDoc(doc(db, "reports/r1"), { requestedBy: "rep1", status: "READY" });
  });
});

const as = (uid, role) => env.authenticatedContext(uid, { role, auth_time: NOW_S }).firestore();

describe("users", () => {
  it("a user can read only their own profile", async () => {
    await assertSucceeds(getDoc(doc(as("op1", "OPERATOR"), "users/op1")));
    await assertFails(getDoc(doc(as("op1", "OPERATOR"), "users/rep1")));
  });
  it("clients cannot write profiles", async () => {
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "users/op1"), { role: "ADMIN" }));
  });
});

describe("intersections and cameras", () => {
  it("any active role reads intersections; unauthenticated users cannot", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "intersections/INT-001")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "intersections/INT-001")));
  });
  it("cameras are readable by staff but not by REPORTER", async () => {
    await assertSucceeds(getDoc(doc(as("op1", "OPERATOR"), "cameras/CAM-001-N")));
    await assertFails(getDoc(doc(as("rep1", "REPORTER"), "cameras/CAM-001-N")));
  });
  it("disabled and revoked accounts are refused", async () => {
    await assertFails(getDoc(doc(as("off1", "OPERATOR"), "intersections/INT-001")));
    await assertFails(getDoc(doc(as("rev1", "OPERATOR"), "intersections/INT-001")));
  });
  it("a token without a valid role claim is refused", async () => {
    await assertFails(getDoc(doc(as("op1", "SUPERUSER"), "intersections/INT-001")));
  });
});

describe("signal audit log (SC-04)", () => {
  it("is readable by every active role and never writable by clients", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "signalEvents/e1")));
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "signalEvents/e2"), { source: "MANUAL" }));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "signalEvents/e1")));
  });
});

describe("anomaly alerts (AD-01)", () => {
  it("are readable by every role and changed only through the API", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "anomalyAlerts/a1")));
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "anomalyAlerts/a1"), { status: "RESOLVED" }));
  });
});

describe("emergency events (EV-01)", () => {
  it("are readable by every role and never writable by clients", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "emergencyEvents/x1")));
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "emergencyEvents/x1"), { status: "ROUTE_CONFIRMED" }));
  });
});

describe("camera previews", () => {
  it("are readable by staff only and never writable by clients", async () => {
    await assertSucceeds(getDoc(doc(as("op1", "OPERATOR"), "cameraPreviews/CAM-001-N")));
    await assertFails(getDoc(doc(as("rep1", "REPORTER"), "cameraPreviews/CAM-001-N")));
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "cameraPreviews/CAM-001-N"), { jpeg: "x" }));
  });
});

describe("traffic history", () => {
  it("hourly aggregates are readable by any active role; snapshots are API-only", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "hourlyAggregates/INT-001_2026123015")));
    await assertFails(getDoc(doc(as("op1", "OPERATOR"), "trafficSnapshots/s1")));
  });
  it("daily aggregates are readable by any active role and never writable by clients (HR-02)", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "dailyAggregates/INT-001_20261230")));
    await assertFails(setDoc(doc(as("adm1", "ADMIN"), "dailyAggregates/INT-001_20261230"), { vehicles: 1 }));
  });
});

describe("report records (HR-03)", () => {
  it("the requester and ADMIN can read a record; other users cannot; clients never write", async () => {
    await assertSucceeds(getDoc(doc(as("rep1", "REPORTER"), "reports/r1")));
    await assertSucceeds(getDoc(doc(as("adm1", "ADMIN"), "reports/r1")));
    await assertFails(getDoc(doc(as("op1", "OPERATOR"), "reports/r1")));
    await assertFails(setDoc(doc(as("rep1", "REPORTER"), "reports/r2"), { requestedBy: "rep1" }));
  });
});

describe("default deny", () => {
  it("client writes to any collection are denied", async () => {
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "intersections/INT-002"), { name: "x" }));
    await assertFails(setDoc(doc(as("op1", "OPERATOR"), "currentTrafficState/INT-001"), { lanes: {} }));
  });
  it("unlisted collections are not readable", async () => {
    await assertFails(getDoc(doc(as("op1", "OPERATOR"), "auditLogs/a1")));
  });
});
