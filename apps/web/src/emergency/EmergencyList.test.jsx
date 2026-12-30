import { fireEvent, render, screen, within } from "@testing-library/react";
import EmergencyList from "./EmergencyList.jsx";

const NOW = 10_000_000;
const intersections = [
  { id: "INT-001", name: "Akbar Chowk", links: [{ to: "INT-002", phase: "EW" }], corridors: [] },
  { id: "INT-002", name: "Doctors Hospital Chowk", links: [{ to: "INT-001", phase: "EW" }] },
];
const pending = { id: "e1", status: "PENDING_ROUTE", label: "ambulance", intersectionId: "INT-001", approach: "W", confidence: 0.7, createdAt: NOW - 25_000 };
const active = { id: "e2", status: "ACTIVE", label: "fire engine", intersectionId: "INT-002", approach: "E", confidence: 0.8,
  activatedAt: NOW - 42_000, route: [{ intersectionId: "INT-002", phase: "EW" }, { intersectionId: "INT-001", phase: "EW" }] };
const handlers = () => ({ onConfirm: vi.fn().mockResolvedValue({}), onReject: vi.fn().mockResolvedValue({}), onCancel: vi.fn() });

test("shows location, status, reminder and the corridor with its hold duration (TID22)", () => {
  render(<EmergencyList events={[pending, active]} intersections={intersections} now={NOW} canAct {...handlers()} />);
  const items = within(screen.getByLabelText("Emergency alerts")).getAllByRole("listitem").filter((li) => li.parentElement.getAttribute("aria-label") === "Emergency alerts");
  for (const text of ["Ambulance", "at Akbar Chowk (W approach)", "Awaiting route confirmation (25 s)", "Reminder: choose a route"]) {
    expect(items[0]).toHaveTextContent(text);
  }
  expect(items[1]).toHaveTextContent("Green corridor active for 42 s: Doctors Hospital Chowk → Akbar Chowk");
  expect(screen.getByLabelText("Corridor route")).toHaveTextContent("1. Doctors Hospital Chowk - EW green2. Akbar Chowk - EW green");
});

test("operators choose a route from the alert and can cancel an active corridor", async () => {
  const h = handlers();
  render(<EmergencyList events={[pending, active]} intersections={intersections} now={NOW} canAct {...h} />);
  fireEvent.click(screen.getByRole("button", { name: "Choose route" }));
  fireEvent.click(screen.getByRole("button", { name: "+ Doctors Hospital Chowk" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm route and start corridor" }));
  await screen.findByRole("button", { name: "Choose route" });
  expect(h.onConfirm).toHaveBeenCalledWith("e1", ["INT-001", "INT-002"]);
  fireEvent.click(screen.getByRole("button", { name: "Cancel corridor" }));
  expect(h.onCancel).toHaveBeenCalledWith("e2");
});

test("REPORTER sees alerts without actions; the compact banner hides when there is nothing", () => {
  render(<EmergencyList events={[pending]} intersections={intersections} now={NOW} canAct={false} {...handlers()} />);
  expect(screen.queryByRole("button", { name: "Choose route" })).toBeNull();
  const { container } = render(<EmergencyList events={[]} intersections={intersections} now={NOW} canAct compact {...handlers()} />);
  expect(container).toBeEmptyDOMElement();
});
