// TID19 (EV-03): the emergency threshold is configurable, applied within 1 s and logged.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { doc, onSnapshot } from "firebase/firestore";
import { client, createUser, db, resetEmulators, app } from "./emulator.js";

let admin, operator;
beforeAll(async () => {
  await resetEmulators();
  const a = await createUser("admin01", "ADMIN");
  const o = await createUser("operator01", "OPERATOR");
  admin = client("ev03-admin");
  operator = client("ev03-op");
  await admin.signIn(a.email);
  await operator.signIn(o.email);
});
afterAll(async () => { await admin?.close(); await operator?.close(); });

const setThreshold = async (value) => request(app).patch("/api/admin/settings")
  .set("Authorization", `Bearer ${await admin.token()}`).send({ emergencyThreshold: value });

describe("TID19 - emergency threshold 0.50 -> 0.60 -> 0.50", () => {
  it("each change reaches a dashboard listener within 1 s and is audited with updatedBy", async () => {
    for (const value of [0.6, 0.5]) {
      const seen = new Promise((resolve) => {
        const unsub = onSnapshot(doc(operator.db, "settings", "system"), (s) => {
          if (s.data()?.emergencyThreshold === value) { unsub(); resolve(performance.now()); }
        });
      });
      const t0 = performance.now();
      const res = await setThreshold(value);
      expect(res.status).toBe(200);
      expect((await seen) - t0).toBeLessThanOrEqual(1000);
    }
    const settings = (await db.collection("settings").doc("system").get()).data();
    expect(settings.emergencyThreshold).toBe(0.5);
    expect(settings.updatedBy).toBeTruthy();
    expect(settings.updatedAt).toBeTruthy();
    const audits = (await db.collection("auditLogs").where("action", "==", "SETTINGS_CHANGED").get()).docs.map((d) => d.data().details);
    expect(audits).toEqual(expect.arrayContaining([
      { from: { emergencyThreshold: 0.5 }, to: { emergencyThreshold: 0.6 } },
      { from: { emergencyThreshold: 0.6 }, to: { emergencyThreshold: 0.5 } },
    ]));
  });
});
