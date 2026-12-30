import { fireEvent, render, screen, within } from "@testing-library/react";
import { HeatMapView, RAMP, binColour } from "./HeatMap.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

const intersections = [{ id: "INT-001", name: "Akbar Chowk" }, { id: "INT-002", name: "Kalma Chowk" }];
const empty = () => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ mean: null, n: 0 })));
function grid() {
  const cells = empty();
  cells[1][8] = { mean: 120, n: 4 };     // Monday 08:00, the peak
  cells[0][3] = { mean: 6, n: 4 };       // Sunday 03:00
  return { cells, max: 120, hours: 8 };
}

test("colour bins: lowest step near zero, lightest at the maximum, none without data", () => {
  expect(binColour(0, 120)).toBe(RAMP[0]);
  expect(binColour(120, 120)).toBe(RAMP[RAMP.length - 1]);
  expect(binColour(60, 120)).toBe(RAMP[5]);
  expect(binColour(null, 120)).toBeNull();
});

test("7 x 24 grid with Monday first, peak summary, hover readout, legend and table view", () => {
  render(<HeatMapView intersections={intersections} params={{ intersectionId: "INT-001", preset: "28d" }} onParams={vi.fn()} data={grid()} />);
  const g = screen.getByRole("grid");
  const rows = within(g).getAllByRole("row");
  expect(rows.map((r) => within(r).getByRole("rowheader").textContent)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  expect(within(rows[0]).getAllByRole("gridcell")).toHaveLength(24);
  expect(screen.getByText(/Busiest/)).toHaveTextContent("Busiest: Mon 08:00, 120 vehicles/hour");
  fireEvent.mouseEnter(screen.getByLabelText("Sun 03:00: 6 vehicles per hour"));
  expect(screen.getByText("6 vehicles/hour")).toBeInTheDocument();
  expect(screen.getByText(/mean of 4 h/)).toBeInTheDocument();
  expect(screen.getByLabelText("Mon 08:00: 120 vehicles per hour")).toHaveStyle({ background: RAMP[RAMP.length - 1] });
  expect(screen.getByLabelText("Tue 08:00: no data")).toHaveClass("border-dashed");
  expect(screen.getByLabelText("Legend")).toHaveTextContent("120 vehicles/hour");
  const table = screen.getByLabelText("Heat map table");
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent("Mon");
});

test("intersection filter and range change call onParams; empty range is explained", () => {
  const onParams = vi.fn();
  const { rerender } = render(<HeatMapView intersections={intersections} params={{ intersectionId: "INT-001", preset: "28d" }} onParams={onParams} data={grid()} />);
  fireEvent.change(screen.getByLabelText("Intersection"), { target: { value: "INT-002" } });
  fireEvent.change(screen.getByLabelText("Range"), { target: { value: "7d" } });
  expect(onParams).toHaveBeenCalledWith({ intersectionId: "INT-002" });
  expect(onParams).toHaveBeenCalledWith({ preset: "7d" });
  rerender(<HeatMapView intersections={intersections} params={{ intersectionId: "INT-002", preset: "7d" }} onParams={onParams} data={{ cells: empty(), max: 0, hours: 0 }} />);
  expect(screen.getByText("No traffic recorded for this range.")).toBeInTheDocument();
});
