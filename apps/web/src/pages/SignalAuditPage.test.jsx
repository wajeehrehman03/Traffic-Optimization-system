import { fireEvent, render, screen } from "@testing-library/react";
import { SignalAuditView } from "./SignalAuditPage.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

const intersections = [{ id: "INT-001", name: "Akbar Chowk" }, { id: "INT-002", name: "Khokhar Chowk" }];
const events = [
  { id: "a", ts: Date.parse("2026-12-30T10:00:35Z"), oldPhase: "NS", newPhase: "EW", greenSec: 30, source: "FIXED_FALLBACK", reason: "fixed-time plan", actorUid: null },
  { id: "b", ts: Date.parse("2026-12-30T10:00:00Z"), oldPhase: "EW", newPhase: "NS", greenSec: 25, source: "MANUAL", reason: "operator override", actorUid: "op1" },
];
const props = (extra = {}) => ({ intersections, intersectionId: "INT-001", source: "", events, error: null, onIntersection: vi.fn(), onSource: vi.fn(), ...extra });

test("lists each change with local time, phases, green, source, reason and actor (SC-04)", () => {
  render(<SignalAuditView {...props()} />);
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent("30/12/2026, 15:00:35");
  expect(rows[0]).toHaveTextContent("NS → EW30 sFIXED_FALLBACKfixed-time plansystem");
  expect(rows[1]).toHaveTextContent("MANUALoperator overrideop1");
});

test("filters by intersection and source", () => {
  const p = props();
  render(<SignalAuditView {...p} />);
  fireEvent.change(screen.getByLabelText("Intersection"), { target: { value: "INT-002" } });
  fireEvent.change(screen.getByLabelText("Source"), { target: { value: "EMERGENCY" } });
  expect(p.onIntersection).toHaveBeenCalledWith("INT-002");
  expect(p.onSource).toHaveBeenCalledWith("EMERGENCY");
});

test("empty and error states", () => {
  const { unmount } = render(<SignalAuditView {...props({ events: [] })} />);
  expect(screen.getByText("No signal changes recorded for this selection.")).toBeInTheDocument();
  unmount();
  render(<SignalAuditView {...props({ events: [], error: "failed-precondition" })} />);
  expect(screen.getByRole("alert")).toHaveTextContent("failed-precondition");
});
