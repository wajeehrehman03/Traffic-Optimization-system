// TID12 (DM-01): colour coding of live density as seen by a signed-in operator through the Security Rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collection, doc, getDocs, onSnapshot } from "firebase/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { buildMapItems } from "../../web/src/map/mapModel.js";
import { client, createUser, db, resetEmulators } from "./emulator.js";

const DENSITIES = [0.2, 0.5, 0.8];
const EXPECTED = { 0.2: "green", 0.5: "amber", 0.8: "red" };
const ids = Array.from({ length: 12 }, (_, i) => `INT-${String(i + 1).padStart(3, "0")}`);
const densityOf = (i) => DENSITIES[i % DENSITIES.length];

let browser;
beforeAll(async () => {
  await resetEmulators();
  const op = await createUser("operator01", "OPERATOR");
  const batch = db.batch();
  ids.forEach((id, i) => {
    batch.set(db.collection("intersections").doc(id), {
      name: `Intersection ${i + 1}`, location: { lat: 31.45 + i * 0.002, lng: 74.27 }, approaches: ["N", "E", "S", "W"], active: true,
    });
    batch.set(db.collection("currentTrafficState").doc(id), {
      intersectionId: id, density: densityOf(i), source: "simulated", updatedAt: FieldValue.serverTimestamp(),
    });
  });
  await batch.commit();
  browser = client("tid12");
  await browser.signIn(op.email);
});

afterAll(async () => browser?.close());

describe("TID12 - map colour coding follows density", () => {
  it("colours all 12 intersections green < 0.40, amber 0.40-0.70, red > 0.70", async () => {
    const [iSnap, sSnap] = await Promise.all([
      getDocs(collection(browser.db, "intersections")),
      getDocs(collection(browser.db, "currentTrafficState")),
    ]);
    const intersections = iSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const states = Object.fromEntries(sSnap.docs.map((d) => [d.id, d.data()]));
    const items = buildMapItems(intersections, states);

    expect(items).toHaveLength(12);
    for (const item of items) expect(item.colour).toBe(EXPECTED[item.density]);
  });

  it("a density change reaches the operator's listener within 3 s with the new colour", async () => {
    const target = ids[0];
    const received = new Promise((resolve) => {
      const unsub = onSnapshot(doc(browser.db, "currentTrafficState", target), (snap) => {
        const s = snap.data();
        if (s?.density === 0.9) { unsub(); resolve({ at: Date.now(), s }); }
      });
    });
    const sentAt = Date.now();
    await db.collection("currentTrafficState").doc(target).set(
      { density: 0.9, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const { at, s } = await received;

    expect(at - sentAt).toBeLessThanOrEqual(3_000);
    const [item] = buildMapItems([{ id: target, name: "t", location: { lat: 0, lng: 0 } }], { [target]: s });
    expect(item.colour).toBe("red");
  });
});

describe("TID3 / TID4 - camera registration (VD-01)", () => {
  it.todo("TID3: registers a camera with a valid RTSP URL (201, PENDING then ACTIVE) - enabled with VD-01");
  it.todo("TID4: rejects a malformed RTSP URL with 400 'Invalid RTSP address' - enabled with VD-01");
});
