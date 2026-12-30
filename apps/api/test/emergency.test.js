import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
const net = {
  "INT-001": { links: [{ to: "INT-002", phase: "EW" }] },
  "INT-002": { links: [{ to: "INT-001", phase: "EW" }, { to: "INT-003", phase: "EW" }] },
  "INT-003": { links: [{ to: "INT-002", phase: "EW" }] },
};
let store, app;
beforeEach(() => {
  store = {
    events: { e1: { id: "e1", intersectionId: "INT-001", approach: "W", status: "PENDING_ROUTE" } },
    audits: [], commands: [], confirmed: [],
    async getEmergency(id) { return store.events[id] || null; },
    async getIntersectionsByIds(ids) { return Object.fromEntries(ids.filter((i) => net[i]).map((i) => [i, net[i]])); },
    async confirmEmergencyRoute(id, args) {
      if (store.events[id].status !== "PENDING_ROUTE") return null;
      store.events[id] = { ...store.events[id], status: "ROUTE_CONFIRMED", route: args.route };
      store.confirmed.push(args);
      return "cmd1";
    },
    async setEmergencyStatus(id, from, to) {
      const e = store.events[id];
      if (!e) return null;
      if (!from.includes(e.status)) return false;
      e.status = to;
      return true;
    },
    async createCommand(c) { store.commands.push(c); return "cmd2"; },
    async addAudit(a) { store.audits.push(a); },
  };
  app = createApp({ deps: { auth, store } });
});
const post = (path, body = {}, token = "op1:OPERATOR") => request(app).post(`/api/emergency/${path}`).set("Authorization", `Bearer ${token}`).send(body);

describe("emergency route confirmation (EV-01, Algorithm 12)", () => {
  it("validates the route, stores it with phases and creates one CORRIDOR command atomically", async () => {
    const res = await post("e1/route", { route: ["INT-001", "INT-002", "INT-003"] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ROUTE_CONFIRMED", commandId: "cmd1",
      route: [{ intersectionId: "INT-001", phase: "EW" }, { intersectionId: "INT-002", phase: "EW" }, { intersectionId: "INT-003", phase: "EW" }] });
    const c = store.confirmed[0].command;
    expect(c).toMatchObject({ type: "CORRIDOR", intersectionId: "INT-001", payload: { eventId: "e1" } });
    expect(c.validUntilMs - c.createdAtMs).toBe(60_000);
    expect(store.audits[0].action).toBe("EMERGENCY_ROUTE_CONFIRMED");
  });
  it("never starts a corridor for an invalid route and explains why", async () => {
    expect((await post("e1/route", { route: ["INT-001", "INT-003"] })).body.error).toBe("junctions_not_linked");
    expect((await post("e1/route", { route: ["INT-002", "INT-003"] })).body.error).toBe("route_must_start_at_detection");
    expect((await post("e1/route", {})).body.error).toBe("invalid_route_length");
    expect(store.confirmed).toHaveLength(0);
  });
  it("a route can be confirmed only once", async () => {
    await post("e1/route", { route: ["INT-001", "INT-002"] });
    expect((await post("e1/route", { route: ["INT-001", "INT-002"] })).status).toBe(409);
  });
  it("reject and cancel follow the allowed status changes", async () => {
    expect((await post("e1/cancel")).status).toBe(409);                    // nothing to cancel yet
    expect((await post("e1/reject", { reason: "shadow" })).body.status).toBe("REJECTED");
    expect((await post("e1/route", { route: ["INT-001"] })).status).toBe(409);
    store.events.e2 = { id: "e2", intersectionId: "INT-001", status: "ACTIVE", route: [{ intersectionId: "INT-001", phase: "EW" }] };
    const res = await post("e2/cancel");
    expect(res.body).toMatchObject({ status: "CANCELLED", commandId: "cmd2" });
    expect(store.commands[0]).toMatchObject({ type: "CANCEL", payload: { eventId: "e2" } });
  });
  it("REPORTER cannot confirm routes; unknown events are 404", async () => {
    expect((await post("e1/route", { route: ["INT-001"] }, "rep1:REPORTER")).status).toBe(403);
    expect((await post("nope/route", { route: ["INT-001"] })).status).toBe(404);
  });
});
