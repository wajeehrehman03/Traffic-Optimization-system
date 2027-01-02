import { fireEvent, render, screen } from "@testing-library/react";
import HourlyChart, { layoutBars, pkHour } from "./HourlyChart.jsx";
import { rangeFor } from "./exporters.js";
import { ReportsView } from "../pages/ReportsPage.jsx";


const row = (iso, vehicles, d = 0.5) => ({ hourStart: iso, vehicles, meanDensity: d, maxQueue: 3,
  classCounts: { car: vehicles - 2, motorcycle: 1, bus: 1, truck: 0, autoRickshaw: 0 } });
const rows = [row("2026-12-29T19:00:00.000Z", 20, 0.2), row("2026-12-29T20:00:00.000Z", 40, 0.8), row("2026-12-29T21:00:00.000Z", 10)];

test("bars scale to the busiest hour", () => {
  const { max, bars } = layoutBars(rows);
  expect(max).toBe(40);
  expect(bars[1].h).toBeCloseTo(2 * bars[0].h);
  expect(bars[0].x).toBeLessThan(bars[1].x);
});

test("hours are labelled in Pakistan time", () => {
  expect(pkHour("2026-12-29T19:00:00.000Z")).toEqual({ day: "30/12", hour: 0 });
});

test("chart draws one bar per hour coloured by density, with tooltips", () => {
  render(<HourlyChart rows={rows} title="INT-001: vehicles per hour" />);
  const bars = screen.getAllByTestId("bar");
  expect(bars).toHaveLength(3);
  expect(bars[1]).toHaveAttribute("fill", "#ef4444");
  expect(bars[0]).toHaveAttribute("fill", "#22c55e");
  expect(bars[1].textContent).toContain("40 vehicles");
  expect(screen.getByText("30/12")).toBeInTheDocument();
});

test("range presets end on the next whole hour", () => {
  const r = rangeFor("24h", Date.parse("2026-12-30T10:20:00Z"));
  expect(r).toEqual({ from: "2026-12-29T11:00:00.000Z", to: "2026-12-30T11:00:00.000Z" });
  expect(Date.parse(rangeFor("7d").to) - Date.parse(rangeFor("7d").from)).toBe(168 * 3_600_000);
});

test("report view shows totals, busiest hour and export buttons (TID20)", () => {
  const onExportPng = vi.fn();
  const onExportCsv = vi.fn();
  render(<ReportsView intersections={[{ id: "INT-001", name: "Akbar Chowk" }]} report={{ rows, totals: { vehicles: 70, hours: 3 } }}
    loading={false} error={null} params={{ intersectionId: "INT-001", preset: "24h" }} onParams={vi.fn()}
    onExportPng={onExportPng} onExportCsv={onExportCsv} chartRef={{ current: null }} />);
  const totals = screen.getByLabelText("Totals");
  expect(totals).toHaveTextContent("Vehicles70");
  expect(totals).toHaveTextContent("Busiest hour01:00 (40)");
  expect(totals).toHaveTextContent("Cars64");
  fireEvent.click(screen.getByRole("button", { name: "Export PNG" }));
  fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  expect(onExportPng).toHaveBeenCalled();
  expect(onExportCsv).toHaveBeenCalled();
});

test("empty range disables export", () => {
  render(<ReportsView intersections={[]} report={{ rows: [], totals: { vehicles: 0, hours: 0 } }} loading={false} error={null}
    params={{ intersectionId: "INT-001", preset: "24h" }} onParams={vi.fn()} onExportPng={vi.fn()} onExportCsv={vi.fn()} chartRef={{ current: null }} />);
  expect(screen.getByText("No traffic recorded for this range.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
});

test("report range presets (KAN-187): PKT calendar days, 90 days, custom; daily mode beyond 8 days", async () => {
  const { rangeFor, usesDaily } = await import("./exporters.js");
  const now = Date.parse("2027-01-02T10:20:00Z");                      // 15:20 PKT
  expect(rangeFor("today", now)).toEqual({ from: "2027-01-01T19:00:00.000Z", to: "2027-01-02T11:00:00.000Z" });
  expect(rangeFor("yesterday", now)).toEqual({ from: "2026-12-31T19:00:00.000Z", to: "2027-01-01T19:00:00.000Z" });
  expect(rangeFor("custom", now, { from: "2026-12-01", to: "2026-12-31" })).toEqual({ from: "2026-11-30T19:00:00.000Z", to: "2026-12-31T19:00:00.000Z" });
  expect(usesDaily(rangeFor("7d", now))).toBe(false);
  expect(usesDaily(rangeFor("90d", now))).toBe(true);
});
