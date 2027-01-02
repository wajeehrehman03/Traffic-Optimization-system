import { describe, expect, test } from "vitest";
import { CORRIDOR_MS, ORPHAN_MS, cameraRecovery, control, emptySimulation, scenario, tick } from "../src/sim/engine.js";

const T0 = Date.parse("2027-01-02T13:00:00Z");

// Traffic store stand-in that records every call processIngest makes.
function fakeTraffic(commands = []) {
  const calls = [];
  const rec = (name, ret) => async (...a) => { calls.push([name, ...a]); return ret; };
  let pending = [...commands];
  return {
    calls,
    queue: (c) => pending.push(c),
    extendGreen: rec("extendGreen", {}), applyModeChange: rec("applyModeChange", {}), applySignal: rec("applySignal", { duplicate: false }),
    createEmergency: rec("createEmergency", { duplicate: false }), upsertAnomaly: rec("upsertAnomaly", { written: true }),
    updateEmergencyStatus: rec("updateEmergencyStatus", true), recordCommandResult: rec("recordCommandResult", true),
    takeCommands: async (ids) => { calls.push(["takeCommands", ids]); if (!ids?.length) return []; const out = pending; pending = []; return out; },
    applyState: rec("applyState", { duplicate: false }), applySnapshot: rec("applySnapshot", { duplicate: false }),
    updateCameraStatus: rec("updateCameraStatus", true), previewCameras: async () => [], writePreview: rec("writePreview"),
  };
}
const named = (calls, n) => calls.filter((c) => c[0] === n);
const running = (over = {}) => ({ ...control(emptySimulation(), "start", { minutes: 30, uid: "u1", nowMs: T0 }), ...over });

describe("simulation controls (KAN-196)", () => {
  test("start, pause, resume, stop, reset and profile changes", () => {
    const s = running();
    expect(s).toMatchObject({ status: "RUNNING", profile: "normal", until: T0 + 30 * 60_000, updatedBy: "u1" });
    expect(control(s, "pause", { uid: "u2", nowMs: T0 }).status).toBe("PAUSED");
    expect(control(control(s, "pause", { nowMs: T0 }), "resume", { nowMs: T0 + 1000 }).status).toBe("RUNNING");
    expect(control(s, "stop", { nowMs: T0 }).status).toBe("STOPPED");
    expect(control(s, "reset", { nowMs: T0 })).toMatchObject({ status: "STOPPED", runId: null, state: { its: {}, effects: [], corridors: [] } });
    expect(control(s, "profile", { profile: "heavy", nowMs: T0 }).profile).toBe("heavy");
  });

  test("rejects bad input and limits the duration", () => {
    expect(control(emptySimulation(), "start", { minutes: 500, nowMs: T0 }).error).toBe("invalid_minutes");
    expect(control(emptySimulation(), "start", { profile: "rush", nowMs: T0 }).error).toBe("invalid_profile");
    expect(control(emptySimulation(), "pause", { nowMs: T0 }).error).toBe("not_running");
    expect(control(emptySimulation(), "jump", { nowMs: T0 }).error).toBe("invalid_action");
  });
});

describe("simulation ticks", () => {
  test("first tick sends state for every intersection through the ingest path, labelled demo-sim", async () => {
    const traffic = fakeTraffic();
    const { sim, sent } = await tick(running(), { traffic, intersectionIds: ["INT-001", "INT-002", "INT-003"], nowMs: T0 });
    expect(sent).toBe(3);
    expect(named(traffic.calls, "applyState").map((c) => c[1].intersectionId)).toEqual(["INT-001", "INT-002", "INT-003"]);
    expect(named(traffic.calls, "applyState")[0][2]).toMatchObject({ workerId: "demo-sim" });
    expect(Object.keys(sim.state.its)).toHaveLength(3);
    expect(sim.seq).toBeGreaterThan(3);
  });

  test("does nothing when paused and stops itself at the end time", async () => {
    const traffic = fakeTraffic();
    expect((await tick({ ...running(), status: "PAUSED" }, { traffic, intersectionIds: ["INT-001"], nowMs: T0 })).sent).toBe(0);
    const out = await tick(running(), { traffic, intersectionIds: ["INT-001"], nowMs: T0 + 31 * 60_000 });
    expect(out).toMatchObject({ expired: true, sim: { status: "STOPPED" } });
  });

  test("camera failure scenario: camera reported offline, then no data from that junction", async () => {
    const traffic = fakeTraffic();
    const { sim, body } = scenario(running(), "camera_failure", { intersectionId: "INT-002", nowMs: T0, run: "r1" });
    expect(body.cameras).toEqual([{ id: "CAM-002-N", status: "OFFLINE", lastFrameAt: new Date(T0).toISOString() }]);
    expect(body.anomalies[0]).toMatchObject({ type: "DATA_QUALITY", intersectionId: "INT-002" });
    await tick(sim, { traffic, intersectionIds: ["INT-001", "INT-002"], nowMs: T0 + 1000 });
    expect(named(traffic.calls, "applyState").map((c) => c[1].intersectionId)).toEqual(["INT-001"]);
  });

  test("failed cameras are reported ACTIVE again when Demo Mode expires (KAN-201)", async () => {
    const traffic = fakeTraffic();
    const { sim } = scenario(running(), "camera_failure", { intersectionId: "INT-002", nowMs: T0, run: "r1" });
    expect(cameraRecovery(sim, T0 + 1000).cameras).toEqual([{ id: "CAM-002-N", status: "ACTIVE", lastFrameAt: new Date(T0 + 1000).toISOString() }]);
    expect(cameraRecovery(running(), T0)).toBeNull();
    const out = await tick({ ...sim, until: T0 + 2000 }, { traffic, intersectionIds: ["INT-002"], nowMs: T0 + 2000 });
    expect(out.expired).toBe(true);
    expect(named(traffic.calls, "updateCameraStatus").map((c) => c.slice(1))).toContainEqual(expect.arrayContaining([expect.objectContaining({ id: "CAM-002-N", status: "ACTIVE" })]));
  });

  test("an emergency can carry the detector's label and confidence from a demo clip (KAN-207)", () => {
    const e = scenario(running(), "emergency", { intersectionId: "INT-007", nowMs: T0, run: "r", label: "fire engine", confidence: 0.67 }).body.emergencies[0];
    expect(e).toMatchObject({ label: "fire engine", confidence: 0.67, cameraId: "CAM-007-N" });
    expect(scenario(running(), "emergency", { intersectionId: "INT-007", nowMs: T0, label: "taxi" }).error).toBe("invalid_label");
    expect(scenario(running(), "emergency", { intersectionId: "INT-007", nowMs: T0, confidence: 1.5 }).error).toBe("invalid_confidence");
  });

  test("a demo corridor lost from the engine state is released once overdue (KAN-208)", async () => {
    const traffic = fakeTraffic();
    traffic.openDemoEmergencies = async () => [
      { id: "lost", status: "ACTIVE", commandId: "c1", activatedAt: T0 - ORPHAN_MS - 1000 },
      { id: "young", status: "ACTIVE", commandId: "c2", activatedAt: T0 - 10_000 },
      { id: "tracked", status: "ACTIVE", commandId: "c3", activatedAt: T0 - ORPHAN_MS - 1000 }];
    const sim = running({ state: { its: {}, effects: [], corridors: [{ eventId: "tracked", commandId: "c3", route: [], releaseAt: T0 + 5000 }] } });
    const out = await tick(sim, { traffic, intersectionIds: [], nowMs: T0 });
    const released = named(traffic.calls, "updateEmergencyStatus").map((c) => c[1]);
    expect(released).toEqual([expect.objectContaining({ eventId: "lost", status: "RELEASED" })]);
    expect(named(traffic.calls, "recordCommandResult").map((c) => c[1].id)).toEqual(["c1"]);
    const again = fakeTraffic();
    again.openDemoEmergencies = traffic.openDemoEmergencies;
    await tick(out.sim, { traffic: again, intersectionIds: [], nowMs: T0 + 10_000 });       // same minute: not checked again
    expect(named(again.calls, "updateEmergencyStatus").filter((c) => c[1].detail.includes("recovery"))).toEqual([]);
  });

  test("scenarios need a running simulation and a valid junction", () => {
    expect(scenario(emptySimulation(), "accident", { intersectionId: "INT-001", nowMs: T0 }).error).toBe("simulation_not_running");
    expect(scenario(running(), "flood", { intersectionId: "INT-001", nowMs: T0 }).error).toBe("invalid_scenario");
    expect(scenario(running(), "emergency", { intersectionId: "x", nowMs: T0 }).error).toBe("invalid_intersection");
    expect(scenario(running(), "emergency", { intersectionId: "INT-007", nowMs: T0, run: "r" }).body.emergencies[0])
      .toMatchObject({ intersectionId: "INT-007", cameraId: "CAM-007-N", label: "ambulance" });
  });

  test("emergency corridor (KAN-197): confirmed route goes ACTIVE with EMERGENCY greens, then RELEASED and APPLIED", async () => {
    const route = [{ intersectionId: "INT-001", phase: "EW" }, { intersectionId: "INT-002", phase: "EW" }];
    const traffic = fakeTraffic([{ id: "cmd1", intersectionId: "INT-001", type: "CORRIDOR", payload: { eventId: "ev1", route } }]);
    const ids = ["INT-001", "INT-002"];
    let { sim } = await tick(running(), { traffic, intersectionIds: ids, nowMs: T0 });
    expect(named(traffic.calls, "updateEmergencyStatus")[0][1]).toMatchObject({ eventId: "ev1", status: "ACTIVE" });
    const greens = named(traffic.calls, "applySignal").filter((c) => c[1].source === "EMERGENCY");
    expect(greens.map((c) => [c[1].intersectionId, c[1].newPhase])).toEqual([["INT-001", "EW"], ["INT-002", "EW"]]);
    expect(sim.state.corridors).toHaveLength(1);

    ({ sim } = await tick(sim, { traffic, intersectionIds: ids, nowMs: T0 + CORRIDOR_MS + 1 }));
    expect(named(traffic.calls, "updateEmergencyStatus").at(-1)[1]).toMatchObject({ eventId: "ev1", status: "RELEASED" });
    expect(named(traffic.calls, "recordCommandResult").at(-1)[1]).toMatchObject({ id: "cmd1", status: "APPLIED" });
    expect(sim.state.corridors).toHaveLength(0);
  });

  test("operator override on a simulated junction becomes a MANUAL phase change", async () => {
    const traffic = fakeTraffic();
    let { sim } = await tick(running(), { traffic, intersectionIds: ["INT-003"], nowMs: T0 });
    traffic.queue({ id: "ov1", intersectionId: "INT-003", type: "OVERRIDE", createdBy: "op1", payload: { phase: "NS", durationSec: 30, reason: "clear queue" } });
    ({ sim } = await tick(sim, { traffic, intersectionIds: ["INT-003"], nowMs: T0 + 10_000 }));
    const manual = named(traffic.calls, "applySignal").find((c) => c[1].source === "MANUAL");
    expect(manual[1]).toMatchObject({ intersectionId: "INT-003", newPhase: "NS", greenSec: 30, commandId: "ov1", actorUid: "op1" });
    expect(named(traffic.calls, "recordCommandResult").at(-1)[1]).toMatchObject({ id: "ov1", status: "APPLIED" });
    expect(sim.state.its["INT-003"].stageEndsMs).toBe(T0 + 10_000 + 30_000);
  });
});

describe("anomaly scenarios (KAN-186)", () => {
  test("each raises the detector's alert type through ingest; blockage raises demand, sudden drop lowers it", async () => {
    const types = { stationary_vehicle: "STATIONARY_VEHICLE", road_blockage: "ROAD_BLOCKAGE", wrong_way: "WRONG_WAY", sudden_drop: "SUDDEN_DROP" };
    for (const [scn, type] of Object.entries(types)) {
      const { body } = scenario(running(), scn, { intersectionId: "INT-004", nowMs: T0, run: "r" });
      expect(body.anomalies[0]).toMatchObject({ type, intersectionId: "INT-004", cameraId: "CAM-004-N" });
    }
    const traffic = fakeTraffic();
    const MIDDAY = Date.parse("2027-01-02T07:00:00Z");                    // 12:00 PKT, away from the density ceiling
    const start = { ...running(), until: MIDDAY + 60 * 60_000 };
    const base = (await tick(start, { traffic, intersectionIds: ["INT-004"], nowMs: MIDDAY })).sim;
    const level = async (scn) => {
      const copy = structuredClone(base);                                  // ticks update the junction model in place
      let out = scn ? scenario(copy, scn, { intersectionId: "INT-004", nowMs: MIDDAY, run: "r" }).sim : copy;
      for (let k = 1; k <= 30; k++) out = (await tick(out, { traffic, intersectionIds: ["INT-004"], nowMs: MIDDAY + k * 10_000, rand: () => 0.5 })).sim;
      return Object.values(out.state.its["INT-004"].lanes).reduce((a, b) => a + b, 0) / 4;
    };
    const [normal, blocked, dropped] = [await level(null), await level("road_blockage"), await level("sudden_drop")];
    expect(blocked).toBeGreaterThan(normal);
    expect(dropped).toBeLessThan(normal);
  });
});
