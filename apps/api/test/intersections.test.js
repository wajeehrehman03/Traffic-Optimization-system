import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { validateGreenLimits } from "../src/routes/intersections.js";

const auth = { async verifyIdToken(token) { const [uid, role] = token.split(":"); return { uid, role }; } };
let store, app;
beforeEach(() => {
  const intersections = { "INT-001": { name: "Akbar Chowk" } };
  store = {
    intersections, audits: [],
    async getIntersection(id) { return intersections[id] ? { id, ...intersections[id] } : null; },
    async updateIntersection(id, data) { intersections[id] = { ...intersections[id], ...data }; },
    async addAudit(e) { store.audits.push(e); },
  };
  app = createApp({ deps: { auth, store } });
});
const patch = (body, token = "admin1:ADMIN", id = "INT-001") =>
  request(app).patch(`/api/admin/intersections/${id}/green-limits`).set("Authorization", `Bearer ${token}`).send(body);

describe("PATCH /api/admin/intersections/:id/green-limits (SC-03)", () => {
  it("stores the limits and audits the change with old and new values", async () => {
    const res = await patch({ minGreenSec: 15, maxGreenSec: 45 });
    expect(res.status).toBe(200);
    expect(store.intersections["INT-001"]).toMatchObject({ minGreenSec: 15, maxGreenSec: 45 });
    expect(store.audits[0]).toMatchObject({ action: "GREEN_LIMITS_CHANGED",
      details: { from: { minGreenSec: 10, maxGreenSec: 60 }, to: { minGreenSec: 15, maxGreenSec: 45 } } });
  });
  it.each([
    [{ minGreenSec: 10.5, maxGreenSec: 60 }, "not_integers"],
    [{ minGreenSec: "10", maxGreenSec: 60 }, "not_integers"],
    [{ minGreenSec: 3, maxGreenSec: 60 }, "out_of_bounds"],
    [{ minGreenSec: 10, maxGreenSec: 200 }, "out_of_bounds"],
    [{ minGreenSec: 40, maxGreenSec: 40 }, "min_not_below_max"],
  ])("rejects %j", async (body, error) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect(store.audits).toHaveLength(0);
  });
  it("is ADMIN only and 404s unknown intersections", async () => {
    expect((await patch({ minGreenSec: 15, maxGreenSec: 45 }, "op1:OPERATOR")).status).toBe(403);
    expect((await patch({ minGreenSec: 15, maxGreenSec: 45 }, "admin1:ADMIN", "INT-404")).status).toBe(404);
  });
  it("validator accepts the documented defaults", () => {
    expect(validateGreenLimits({ minGreenSec: 10, maxGreenSec: 60 })).toBeNull();
  });
});
