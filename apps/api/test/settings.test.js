import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
let store, app;
beforeEach(() => {
  store = {
    settings: {}, audits: [],
    async getSettings() { return store.settings; },
    async updateSettings(change, uid) { store.settings = { ...store.settings, ...change, updatedBy: uid }; },
    async addAudit(e) { store.audits.push(e); },
  };
  app = createApp({ deps: { auth, store } });
});
const patch = (body, token = "admin1:ADMIN") => request(app).patch("/api/admin/settings").set("Authorization", `Bearer ${token}`).send(body);

describe("system settings (EV-03)", () => {
  it("returns defaults when nothing is stored", async () => {
    const res = await request(app).get("/api/admin/settings").set("Authorization", "Bearer admin1:ADMIN");
    expect(res.body).toEqual({ emergencyThreshold: 0.5, emergencyFrames: 3 });
  });
  it("changes the threshold, records updatedBy and audits old and new values (TID19)", async () => {
    const res = await patch({ emergencyThreshold: 0.6 });
    expect(res.status).toBe(200);
    expect(store.settings).toMatchObject({ emergencyThreshold: 0.6, updatedBy: "admin1" });
    expect(store.audits[0]).toMatchObject({ action: "SETTINGS_CHANGED", target: "settings/system",
      details: { from: { emergencyThreshold: 0.5 }, to: { emergencyThreshold: 0.6 } } });
    await patch({ emergencyThreshold: 0.5 });
    expect(store.audits[1].details).toEqual({ from: { emergencyThreshold: 0.6 }, to: { emergencyThreshold: 0.5 } });
  });
  it.each([
    [{ emergencyThreshold: 0.2 }, "invalid_threshold"], [{ emergencyThreshold: "0.6" }, "invalid_threshold"],
    [{ emergencyFrames: 0 }, "invalid_frames"], [{ emergencyFrames: 2.5 }, "invalid_frames"],
    [{ weights: { density: 1 } }, "unknown_setting"], [{}, "unknown_setting"],
  ])("rejects %j", async (body, error) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect(store.audits).toHaveLength(0);
  });
  it("is ADMIN only", async () => {
    expect((await patch({ emergencyThreshold: 0.6 }, "op1:OPERATOR")).status).toBe(403);
  });
});
