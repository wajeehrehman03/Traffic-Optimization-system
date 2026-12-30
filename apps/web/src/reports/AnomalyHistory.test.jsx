import { fireEvent, render, screen, within } from "@testing-library/react";
import { AnomalyHistoryView, dayRange, defaultDays, historyQuery } from "./AnomalyHistory.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

const intersections = [{ id: "INT-001", name: "Akbar Chowk" }, { id: "INT-002", name: "Kalma Chowk" }];
const filters = { intersectionId: "", type: "", fromDay: "2026-12-14", toDay: "2026-12-20" };
const row = (id, extra = {}) => ({ id, detectedAt: "2026-12-20T07:30:00.000Z", intersectionId: "INT-001", intersectionName: "Akbar Chowk",
  laneId: "N1", type: "BREAKDOWN", rule: "stationary_vehicle", severity: "HIGH", status: "RESOLVED", resolvedAt: "2026-12-20T08:00:00.000Z", ...extra });

test("calendar days are Pakistan time (UTC+5) and the last day is included", () => {
  expect(dayRange("2026-12-14", "2026-12-20")).toEqual({ from: "2026-12-13T19:00:00.000Z", to: "2026-12-20T19:00:00.000Z" });
  expect(defaultDays(Date.parse("2026-12-20T20:00:00Z"))).toEqual({ fromDay: "2026-12-15", toDay: "2026-12-21" });
  expect(historyQuery({ ...filters, intersectionId: "INT-002", type: "CONGESTION" }))
    .toBe("from=2026-12-13T19%3A00%3A00.000Z&to=2026-12-20T19%3A00%3A00.000Z&intersectionId=INT-002&type=CONGESTION");
  expect(historyQuery(filters)).not.toMatch(/intersectionId|type/);
});

test("filters, search, results in PKT, load more and export", () => {
  const props = { onFilters: vi.fn(), onSearch: vi.fn(), onMore: vi.fn(), onExport: vi.fn() };
  render(<AnomalyHistoryView intersections={intersections} filters={filters} result={{ rows: [row("a"), row("b", { resolvedAt: null, status: "ACTIVE" })], nextCursor: "b" }} {...props} />);
  fireEvent.change(screen.getByLabelText("Intersection"), { target: { value: "INT-002" } });
  expect(props.onFilters).toHaveBeenCalledWith({ intersectionId: "INT-002" });
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-10" } });
  expect(props.onFilters).toHaveBeenCalledWith({ fromDay: "2026-12-10" });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(props.onSearch).toHaveBeenCalled();
  const rows = within(screen.getByLabelText("Anomaly history")).getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent("2026-12-20 12:30Akbar Chowk (N1)Breakdownstationary_vehicleHIGHRESOLVED2026-12-20 13:00");
  expect(rows[1]).toHaveTextContent("ACTIVE-");
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  expect(props.onMore).toHaveBeenCalled();
  expect(props.onExport).toHaveBeenCalled();
});

test("empty result and range errors are explained", () => {
  const { rerender } = render(<AnomalyHistoryView intersections={intersections} filters={filters} result={{ rows: [], nextCursor: null }} />);
  expect(screen.getByText("No anomalies in this range.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  rerender(<AnomalyHistoryView intersections={intersections} filters={filters} result={null} error="range_too_long" />);
  expect(screen.getByRole("alert")).toHaveTextContent("choose at most 31 days");
});
