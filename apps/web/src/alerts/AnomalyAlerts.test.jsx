import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AnomalyList } from "./AnomalyAlerts.jsx";


const alerts = [
  { id: "a1", status: "ACTIVE", severity: "HIGH", type: "BREAKDOWN", rule: "stationary_vehicle", intersectionName: "Akbar Chowk", laneId: "N1",
    detectedAt: Date.parse("2026-12-30T10:00:05Z") },
  { id: "a2", status: "ACKNOWLEDGED", severity: "MEDIUM", type: "CONGESTION", rule: "robust_z", intersectionName: "Khokhar Chowk",
    acknowledgedBy: "op1", detectedAt: Date.parse("2026-12-30T09:58:00Z") },
];

test("lists open alerts with time, severity, type, location and status", () => {
  render(<AnomalyList alerts={alerts} canAct onAction={vi.fn()} />);
  const rows = within(screen.getByLabelText("Traffic alerts")).getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("15:00:05HIGHBreakdownstationary_vehicleAkbar Chowk · lane N1Active");
  expect(rows[1]).toHaveTextContent("Acknowledged by op1");
});

test("acknowledge and resolve call the API; acknowledged alerts can only be resolved", async () => {
  const onAction = vi.fn().mockResolvedValue({});
  render(<AnomalyList alerts={alerts} canAct onAction={onAction} />);
  const rows = within(screen.getByLabelText("Traffic alerts")).getAllByRole("row").slice(1);
  fireEvent.click(within(rows[0]).getByRole("button", { name: "Acknowledge" }));
  expect(onAction).toHaveBeenCalledWith("a1", "acknowledge");
  expect(within(rows[1]).queryByRole("button", { name: "Acknowledge" })).toBeNull();
  // Buttons are disabled while an action is in flight: wait until the first one has finished.
  const resolve = within(rows[1]).getByRole("button", { name: "Resolve" });
  await waitFor(() => expect(resolve).toBeEnabled());
  fireEvent.click(resolve);
  expect(onAction).toHaveBeenLastCalledWith("a2", "resolve");
});

test("REPORTER sees no actions; errors and empty state are shown", async () => {
  const { unmount } = render(<AnomalyList alerts={alerts} canAct={false} onAction={vi.fn()} />);
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
  render(<AnomalyList alerts={[alerts[0]]} canAct onAction={vi.fn().mockRejectedValue({ code: "invalid_transition" })} />);
  fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("invalid_transition");

});

test("empty list", () => {
  render(<AnomalyList alerts={[]} canAct onAction={vi.fn()} />);
  expect(screen.getByText("No open traffic alerts.")).toBeInTheDocument();
});

test("incident ids, descriptions and filters (KAN-192)", async () => {
  const { describe: describeIncident, filterIncidents, incidentId } = await import("./AnomalyAlerts.jsx");
  expect(incidentId({ id: "demo-sim_x_abc123-acc" })).toBe("INC-123ACC");
  expect(describeIncident({ type: "ACCIDENT", intersectionName: "Liberty Chowk", laneId: "E1", details: { lanesBlocked: 1, stationaryS: 75 } }))
    .toBe("Possible collision on Liberty Chowk lane E1, 1 lane blocked, vehicles stopped 75 s.");
  expect(filterIncidents(alerts, { severity: "HIGH" }).map((a) => a.id)).toEqual(["a1"]);
  expect(filterIncidents(alerts, { query: "akbar" })).toHaveLength(alerts.filter((a) => a.intersectionName === "Akbar Chowk").length);
});
