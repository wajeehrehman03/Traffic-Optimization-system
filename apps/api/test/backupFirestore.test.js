import { describe, expect, it } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { decode, encode } from "../scripts/backup-firestore.js";

describe("Firestore backup encoding (FB-9)", () => {
  it("round-trips timestamps, nested maps and arrays through JSON", () => {
    const doc = { name: "Akbar Chowk", at: Timestamp.fromMillis(1798700000000), route: [{ id: "INT-001", t: Timestamp.fromMillis(5) }], n: 3, nil: null };
    const back = decode(JSON.parse(JSON.stringify(encode(doc))));
    expect(back.at).toBeInstanceOf(Timestamp);
    expect(back.at.toMillis()).toBe(1798700000000);
    expect(back.route[0].t.toMillis()).toBe(5);
    expect(back).toMatchObject({ name: "Akbar Chowk", n: 3, nil: null });
  });
});
