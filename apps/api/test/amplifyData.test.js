import { expect, test } from "vitest";
import { amplifyData } from "../src/amplifyData.js";

// Real-time updates: AppSync builds the subscription payload from the mutation's selection set, so a mutation that
// selects only `id` delivers null to the dashboard. Every write must select the full record.
test("create, update and delete select every model field for the subscriptions", async () => {
  const queries = [];
  const db = amplifyData(async (query) => {
    queries.push(query);
    const op = /(create|update|delete)AnomalyAlert/.exec(query)[0];
    return { data: { [op]: { id: "a1" } } };
  });
  await db.create("AnomalyAlert", { id: "a1", intersectionId: "INT-001", type: "CONGESTION", status: "ACTIVE", detectedAt: 0 });
  await db.update("AnomalyAlert", { id: "a1", status: "ACKNOWLEDGED" });
  await db.remove("AnomalyAlert", "a1");
  expect(queries).toHaveLength(3);
  for (const q of queries) {
    const selection = /AnomalyAlert\([^)]*\) \{ (.*) \}/.exec(q)[1];
    for (const f of ["id", "status", "intersectionId", "detectedAt", "details", "feed", "updatedAt"]) expect(selection.split(" ")).toContain(f);
  }
});
