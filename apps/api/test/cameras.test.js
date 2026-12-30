import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { parseRtsp } from "../src/rtsp.js";

const auth = {
  async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; },
};

function fakeStore() {
  const cameras = {};
  const audits = [];
  return {
    cameras, audits,
    async getIntersection(id) { return id === "INT-001" ? { id } : null; },
    async getCamera(id) { return cameras[id] || null; },
    async createCamera(id, data) { cameras[id] = data; },
    async deleteCamera(id) { delete cameras[id]; },
    async addAudit(e) { audits.push(e); },
  };
}

let store, app;
beforeEach(() => { store = fakeStore(); app = createApp({ deps: { auth, store } }); });
const post = (body, token = "admin1:ADMIN") =>
  request(app).post("/api/admin/cameras").set("Authorization", `Bearer ${token}`).send(body);

describe("parseRtsp", () => {
  it.each([
    ["rtsp://10.0.5.21/stream1", "10.0.5.21/stream1"],
    ["rtsp://cam.local:8554/live/main", "cam.local:8554/live/main"],
    ["rtsps://10.0.5.22", "10.0.5.22"],
  ])("accepts %s", (url, host) => expect(parseRtsp(url).rtspHost).toBe(host));

  it.each(["http//camera-1", "http://10.0.5.21/stream1", "rtsp://", "camera-1", "", null, "rtsp://a b/c"])(
    "rejects %s", (url) => expect(parseRtsp(url)).toBeNull());

  it("strips credentials so they are never stored", () => {
    const r = parseRtsp("rtsp://admin:secret@10.0.5.21/stream1");
    expect(r).toEqual({ scheme: "rtsp", rtspHost: "10.0.5.21/stream1", credentialsStripped: true });
  });
});

describe("POST /api/admin/cameras", () => {
  it("TID3: registers a camera as PENDING without credentials", async () => {
    const res = await post({ intersectionId: "INT-001", approach: "N", rtspUrl: "rtsp://user:pw@10.0.5.21/stream1" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: "CAM-001-N", status: "PENDING", rtspHost: "10.0.5.21/stream1", credentialsStripped: true });
    expect(JSON.stringify(store.cameras)).not.toMatch(/pw|user/);
    expect(store.audits[0].action).toBe("CAMERA_REGISTERED");
  });

  it("TID4: rejects a malformed RTSP address with 400 and creates nothing", async () => {
    const res = await post({ intersectionId: "INT-001", approach: "N", rtspUrl: "http//camera-1" });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid RTSP address");
    expect(store.cameras).toEqual({});
  });

  it("validates intersection and approach, and refuses duplicates", async () => {
    expect((await post({ intersectionId: "INT-1", approach: "N", rtspUrl: "rtsp://h/p" })).status).toBe(400);
    expect((await post({ intersectionId: "INT-001", approach: "X", rtspUrl: "rtsp://h/p" })).status).toBe(400);
    expect((await post({ intersectionId: "INT-404", approach: "N", rtspUrl: "rtsp://h/p" })).status).toBe(404);
    await post({ intersectionId: "INT-001", approach: "E", rtspUrl: "rtsp://h/p" });
    expect((await post({ intersectionId: "INT-001", approach: "E", rtspUrl: "rtsp://h/p" })).status).toBe(409);
  });

  it("is ADMIN only", async () => {
    expect((await post({ intersectionId: "INT-001", approach: "N", rtspUrl: "rtsp://h/p" }, "op1:OPERATOR")).status).toBe(403);
  });

  it("removes a camera", async () => {
    await post({ intersectionId: "INT-001", approach: "S", rtspUrl: "rtsp://h/p" });
    const res = await request(app).delete("/api/admin/cameras/CAM-001-S").set("Authorization", "Bearer admin1:ADMIN");
    expect(res.status).toBe(204);
    expect(store.cameras["CAM-001-S"]).toBeUndefined();
  });
});

describe("POST /api/cameras/:id/preview (VD-04)", () => {
  const preview = (body, token = "op1:OPERATOR", id = "CAM-001-N") =>
    request(app).post(`/api/cameras/${id}/preview`).set("Authorization", `Bearer ${token}`).send(body);

  beforeEach(async () => {
    store.cameras["CAM-001-N"] = { status: "ACTIVE" };
    store.setPreviewRequest = async (id, until) => { store.cameras[id].previewRequestedUntil = until; };
  });

  it("staff start a 60 s preview window and can stop it", async () => {
    const before = Date.now();
    const res = await preview({ action: "start" });
    expect(res.status).toBe(200);
    expect(store.cameras["CAM-001-N"].previewRequestedUntil).toBeGreaterThanOrEqual(before + 60_000);
    await preview({ action: "stop" }, "admin1:ADMIN");
    expect(store.cameras["CAM-001-N"].previewRequestedUntil).toBeNull();
  });

  it("is refused for REPORTER, unknown cameras and bad actions", async () => {
    expect((await preview({ action: "start" }, "rep1:REPORTER")).status).toBe(403);
    expect((await preview({ action: "start" }, "op1:OPERATOR", "CAM-404-N")).status).toBe(404);
    expect((await preview({ action: "record" })).status).toBe(400);
  });
});
