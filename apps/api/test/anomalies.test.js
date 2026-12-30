import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
let store, app;
beforeEach(() => {
  store = {
    alerts: { a1: { status: "ACTIVE" }, a2: { status: "RESOLVED" } }, audits: [],
    async transitionAnomaly(id, from, to, uid, note) {
      const a = store.alerts[id];
      if (!a) return null;
      if (!from.includes(a.status)) return false;
      Object.assign(a, { status: to, by: uid, note });
      return true;
    },
    async addAudit(e) { store.audits.push(e); },
  };
  app = createApp({ deps: { auth, store } });
});
const post = (path, body = {}, token = "op1:OPERATOR") => request(app).post(`/api/anomalies/${path}`).set("Authorization", `Bearer ${token}`).send(body);

describe("alert centre actions (AD-02)", () => {
  it("acknowledge then resolve, storing who did it and an audit entry", async () => {
    expect((await post("a1/acknowledge")).body).toEqual({ id: "a1", status: "ACKNOWLEDGED" });
    expect((await post("a1/resolve", { note: "tow truck cleared it" })).body.status).toBe("RESOLVED");
    expect(store.alerts.a1).toMatchObject({ status: "RESOLVED", by: "op1", note: "tow truck cleared it" });
    expect(store.audits.map((a) => a.action)).toEqual(["ANOMALY_ACKNOWLEDGED", "ANOMALY_RESOLVED"]);
  });
  it("refuses invalid transitions and unknown alerts or actions", async () => {
    expect((await post("a2/acknowledge")).status).toBe(409);
    expect((await post("nope/resolve")).status).toBe(404);
    expect((await post("a1/delete")).status).toBe(404);
  });
  it("is limited to ADMIN and OPERATOR", async () => {
    expect((await post("a1/resolve", {}, "rep1:REPORTER")).status).toBe(403);
  });
});

describe("anomaly history and CSV export (AD-03)", () => {
  const ts = (iso) => ({ toDate: () => new Date(iso) });
  const alert = (i) => ({ id: `h${i}`, detectedAt: ts(new Date(Date.UTC(2026, 11, 20, 12) - i * 60_000).toISOString()),
    intersectionId: "INT-001", intersectionName: i === 0 ? 'Akbar Chowk, "north"' : "Akbar Chowk", laneId: "N1", cameraId: "CAM-001-N",
    type: "CONGESTION", rule: "robust_z", severity: "MEDIUM", status: "RESOLVED", acknowledgedBy: null, acknowledgedAt: null,
    resolvedBy: "op1", resolvedAt: ts("2026-12-20T13:00:00.000Z"), note: null });
  const all = Array.from({ length: 7 }, (_, i) => alert(i));
  const queries = [];
  beforeEach(() => {
    queries.length = 0;
    store.anomalyHistory = async (q) => {
      queries.push(q);
      const start = q.afterId ? all.findIndex((a) => a.id === q.afterId) + 1 : 0;
      const rows = all.slice(start, start + q.limit);
      return { rows, nextCursor: rows.length === q.limit ? rows[rows.length - 1].id : null };
    };
  });
  const get = (path, token = "rep1:REPORTER") => request(app).get(`/api/anomalies${path}`).set("Authorization", `Bearer ${token}`);
  const range = "from=2026-12-14T19:00:00.000Z&to=2026-12-21T19:00:00.000Z";

  it("returns one page newest first with a cursor, for every role", async () => {
    const res = await get(`?intersectionId=INT-001&type=CONGESTION&limit=5&${range}`);
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r) => r.id)).toEqual(["h0", "h1", "h2", "h3", "h4"]);
    expect(res.body.rows[0]).toMatchObject({ detectedAt: "2026-12-20T12:00:00.000Z", resolvedAt: "2026-12-20T13:00:00.000Z", status: "RESOLVED" });
    expect(res.body.nextCursor).toBe("h4");
    expect(queries[0]).toMatchObject({ intersectionId: "INT-001", type: "CONGESTION", limit: 5, afterId: null });
    const next = await get(`?limit=5&cursor=h4&${range}`, "op1:OPERATOR");
    expect(next.body.rows.map((r) => r.id)).toEqual(["h5", "h6"]);
    expect(next.body.nextCursor).toBeNull();
  });

  it("rejects bad filters and ranges longer than 31 days", async () => {
    expect((await get(`?intersectionId=X&${range}`)).body.error).toBe("invalid_intersection");
    expect((await get(`?type=FIRE&${range}`)).body.error).toBe("invalid_type");
    expect((await get("?from=2026-11-01T00:00:00Z&to=2026-12-15T00:00:00Z")).body.error).toBe("range_too_long");
    expect((await get(`?limit=500&${range}`)).body.error).toBe("invalid_limit");
    expect((await get(`?cursor=a/b&${range}`)).status).toBe(400);
  });

  it("CSV contains every matching alert across pages, with quoting", async () => {
    const res = await get(`/export.csv?intersectionId=INT-001&${range}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["x-rows"]).toBe("7");
    const lines = res.text.trim().split("\n");
    expect(lines[0]).toBe("id,detectedAt,intersectionId,intersectionName,laneId,cameraId,type,rule,severity,status,acknowledgedBy,acknowledgedAt,resolvedBy,resolvedAt,note");
    expect(lines).toHaveLength(8);
    expect(lines[1]).toBe('h0,2026-12-20T12:00:00.000Z,INT-001,"Akbar Chowk, ""north""",N1,CAM-001-N,CONGESTION,robust_z,MEDIUM,RESOLVED,,,op1,2026-12-20T13:00:00.000Z,');
  });

  it("requires sign-in", async () => {
    expect((await request(app).get(`/api/anomalies?${range}`)).status).toBe(401);
  });
});
