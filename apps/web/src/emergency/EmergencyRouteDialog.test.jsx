import { fireEvent, render, screen } from "@testing-library/react";
import EmergencyRouteDialog from "./EmergencyRouteDialog.jsx";

const intersections = [
  { id: "INT-001", name: "Akbar Chowk", links: [{ to: "INT-002", phase: "EW" }],
    corridors: [{ name: "Hospital route", route: ["INT-001", "INT-002", "INT-003"] }] },
  { id: "INT-002", name: "Doctors Hospital Chowk", links: [{ to: "INT-001", phase: "EW" }, { to: "INT-003", phase: "EW" }] },
  { id: "INT-003", name: "Khokhar Chowk", links: [{ to: "INT-002", phase: "EW" }, { to: "INT-005", phase: "NS" }] },
  { id: "INT-005", name: "Shaukat Khanum Chowk", links: [{ to: "INT-003", phase: "NS" }] },
];
const event = { id: "e1", intersectionId: "INT-001", approach: "W", label: "ambulance", confidence: 0.72 };
const view = (props = {}) => render(<EmergencyRouteDialog event={event} intersections={intersections}
  onConfirm={vi.fn().mockResolvedValue({})} onReject={vi.fn().mockResolvedValue({})} {...props} />);

test("explains that nothing changes until a route is confirmed", () => {
  view();
  expect(screen.getByRole("alertdialog")).toHaveTextContent("Ambulance detected at Akbar Chowk (W approach)");
  expect(screen.getByText(/No signals change until you confirm a route/)).toBeInTheDocument();
});

test("a predefined corridor fills the route with the required phases", () => {
  const onConfirm = vi.fn().mockResolvedValue({});
  view({ onConfirm });
  fireEvent.click(screen.getByRole("button", { name: /Hospital route/ }));
  expect(screen.getByLabelText("Route")).toHaveTextContent("1. Akbar Chowk (EW green)2. Doctors Hospital Chowk (EW green)3. Khokhar Chowk (EW green)");
  fireEvent.click(screen.getByRole("button", { name: "Confirm route and start corridor" }));
  expect(onConfirm).toHaveBeenCalledWith(["INT-001", "INT-002", "INT-003"]);
});

test("only linked junctions can be added, and the phase follows each link", () => {
  view();
  fireEvent.click(screen.getByRole("button", { name: "+ Doctors Hospital Chowk" }));
  fireEvent.click(screen.getByRole("button", { name: "+ Khokhar Chowk" }));
  expect(screen.queryByRole("button", { name: "+ Akbar Chowk" })).toBeNull();      // already in the route
  fireEvent.click(screen.getByRole("button", { name: "+ Shaukat Khanum Chowk" }));
  expect(screen.getByLabelText("Route")).toHaveTextContent("3. Khokhar Chowk (NS green)4. Shaukat Khanum Chowk (NS green)");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getByLabelText("Route")).not.toHaveTextContent("Shaukat");
});

test("reject reports a false detection; errors are shown", async () => {
  const onReject = vi.fn().mockRejectedValue({ code: "not_pending" });
  view({ onReject });
  fireEvent.click(screen.getByRole("button", { name: "Reject (false detection)" }));
  expect(onReject).toHaveBeenCalledWith("false detection");
  expect(await screen.findByRole("alert")).toHaveTextContent("not_pending");
});
