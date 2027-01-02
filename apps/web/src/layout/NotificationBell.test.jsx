import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const NOW = Date.now();
const anomalies = [{ id: "a1", type: "WRONG_WAY", severity: "HIGH", status: "ACTIVE", intersectionId: "INT-003", laneId: "N1", detectedAt: NOW - 60_000 },
  { id: "a2", type: "CONGESTION", severity: "MEDIUM", status: "RESOLVED", intersectionId: "INT-001", detectedAt: NOW - 7_200_000, workerId: "demo-sim" }];
const emergencies = [{ id: "e1", label: "ambulance", status: "PENDING_ROUTE", intersectionId: "INT-002", createdAt: NOW - 5_000 }];
vi.mock("../data.js", () => ({
  newest: () => () => 0,
  watch: (model, _o, onData) => { onData(model === "AnomalyAlert" ? anomalies : emergencies); return () => {}; },
}));
import NotificationBell, { buildNotifications } from "./NotificationBell.jsx";

test("merges alerts and emergencies newest first with unread flags (KAN-202)", () => {
  const list = buildNotifications(anomalies, emergencies, { allBefore: NOW - 3_600_000, ids: ["a:a1"] });
  expect(list.map((n) => [n.id, n.unread])).toEqual([["e:e1", true], ["a:a1", false], ["a:a2", false]]);
  expect(list[0]).toMatchObject({ title: "Ambulance detected", severity: "HIGH", detail: "INT-002 · pending route" });
  expect(list[2]).toMatchObject({ title: "Congestion", demo: true });
});

test("bell shows the unread count, history and marks everything read", () => {
  localStorage.clear();
  render(<MemoryRouter><NotificationBell user="op@test" /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Notifications, 3 unread" }));
  const history = within(screen.getByRole("list", { name: "Notification history" })).getAllByRole("link");
  expect(history.map((a) => a.textContent)).toEqual([expect.stringContaining("Ambulance detected"), expect.stringContaining("Wrong-way driving"),
    expect.stringContaining("Congestion")]);
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("tos.notifications.read.op@test")).allBefore).toBeGreaterThan(0);
});
