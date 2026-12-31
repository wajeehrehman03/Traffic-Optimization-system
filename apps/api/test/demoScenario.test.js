import { describe, expect, it } from "vitest";
import { validatePayload } from "../src/routes/ingest.js";
import { envelope } from "../scripts/demo-scenario.js";

describe("demo scenario (KAN-165)", () => {
  const now = Date.parse("2026-12-31T05:00:00Z");
  it("injects three anomalies in different areas and one ambulance, all valid and labelled", () => {
    const all = envelope("all", now, "scn-test");
    expect(validatePayload(all)).toBeNull();
    expect(all.workerId).toBe("demo-scenario");
    expect(all.anomalies.map((a) => [a.intersectionId, a.type])).toEqual([["INT-007", "CONGESTION"], ["INT-014", "BREAKDOWN"], ["INT-018", "DATA_QUALITY"]]);
    expect(all.emergencies).toEqual([expect.objectContaining({ intersectionId: "INT-001", approach: "W", label: "ambulance" })]);
  });
  it("steps can be sent separately; keys are unique per run", () => {
    expect(envelope("anomalies", now, "a").emergencies).toBeUndefined();
    expect(envelope("emergency", now, "a").anomalies).toBeUndefined();
    expect(envelope("all", now, "a").anomalies[0].key).not.toBe(envelope("all", now, "b").anomalies[0].key);
  });
});
