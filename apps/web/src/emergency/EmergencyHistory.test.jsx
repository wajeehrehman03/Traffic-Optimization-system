import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";

const T = Date.parse("2027-01-02T10:00:00Z");
const rows = [
  { id: "e1", status: "RELEASED", label: "ambulance", confidence: 0.84, intersectionId: "INT-001", approach: "W", workerId: "demo-sim",
    createdAt: T, routeConfirmedAt: T + 12_000, activatedAt: T + 14_000, releasedAt: T + 59_000,
    route: [{ intersectionId: "INT-001", phase: "EW" }, { intersectionId: "INT-002", phase: "EW" }] },
  { id: "e2", status: "REJECTED", label: "police vehicle", confidence: 0.61, intersectionId: "INT-002", approach: "N",
    createdAt: T - 60_000, rejectedAt: T - 52_000, reason: "CNG auto-rickshaw" },
  { id: "e3", status: "PENDING_ROUTE", label: "ambulance", intersectionId: "INT-001", approach: "W", createdAt: T + 100_000 },
];
vi.mock("../data.js", () => ({
  newest: () => () => 0,
  byId: (a, b) => a.id.localeCompare(b.id),
  watch: (model, opts, onData) => {
    if (model === "Intersection") onData([{ id: "INT-001", name: "Akbar Chowk" }, { id: "INT-002", name: "Doctors Hospital Chowk" }]);
    else onData(rows.filter(opts.where));
    return () => {};
  },
}));
vi.mock("../api.js", () => ({ apiFetch: vi.fn() }));
vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: () => ({}) }));
import EmergencyHistory, { describePast } from "./EmergencyHistory.jsx";

test("lists closed events with outcome, decision time and corridor duration; open events are left out (KAN-204)", () => {
  render(<EmergencyHistory />);
  const body = within(screen.getByRole("table", { name: "Emergency history" })).getAllByRole("row").slice(1);
  expect(body).toHaveLength(2);
  expect(body[0]).toHaveTextContent("Ambulance · 84%");
  expect(body[0]).toHaveTextContent("Demo");
  expect(body[0]).toHaveTextContent("Akbar Chowk");
  expect(body[0]).toHaveTextContent("Corridor completed");
  expect(body[0]).toHaveTextContent("12 s");
  expect(body[0]).toHaveTextContent("45 s");
  expect(body[0]).toHaveTextContent("2 junctions");
  expect(body[1]).toHaveTextContent("Rejected (false detection)");
  expect(body[1]).toHaveTextContent("CNG auto-rickshaw");
  expect(body[1]).toHaveTextContent("8 s");
});

test("missing times show a dash", () => {
  expect(describePast({ status: "CANCELLED", createdAt: T })).toMatchObject({ decision: "–", corridor: "–", stops: 0 });
});
