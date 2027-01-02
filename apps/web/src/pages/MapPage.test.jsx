import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MapPage from "./MapPage.jsx";

const render = (ui) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
import { buildMapItems } from "../map/mapModel.js";

// Leaflet needs a real browser; render markers as a plain list instead.
vi.mock("../map/CityMap.jsx", () => ({
  EMERGENCY_BLUE: "#3b82f6",
  default: ({ items, selectedId }) => (
    <ul data-testid="map">{items.map((i) => <li key={i.id} data-selected={i.id === selectedId}>{i.id}</li>)}</ul>
  ),
}));
vi.mock("../map/useTrafficData.js", () => ({ useTrafficData: () => ({ intersections: [], states: {}, error: null }) }));

const intersections = [
  { id: "INT-001", name: "Akbar Chowk", location: { lat: 31.48, lng: 74.29 } },
  { id: "INT-002", name: "Doctors Hospital Chowk", location: { lat: 31.47, lng: 74.28 } },
  { id: "INT-009", name: "Unplaced", location: null },
];

test("buildMapItems keeps only intersections with a location", () => {
  const items = buildMapItems(intersections, { "INT-001": { density: 0.5 } });
  expect(items.map((i) => i.id)).toEqual(["INT-001", "INT-002"]);
  expect(items[0]).toMatchObject({ lat: 31.48, lng: 74.29, density: 0.5 });
  expect(items[1].density).toBeNull();
});

const NOW = 1_000_000;
const fresh = (density) => ({ density, updatedAt: NOW - 5_000 });

test.each([
  [0.2, "normal"], [0.4, "moderate"], [0.69, "moderate"], [0.71, "heavy"], [0.9, "severe"],
])("density %s is coloured %s (DM-01 thresholds)", (density, colour) => {
  const [item] = buildMapItems([intersections[0]], { "INT-001": fresh(density) }, NOW);
  expect(item.colour).toBe(colour);
});

test("data older than 90 s, or missing, is shown as stale", () => {
  const items = buildMapItems(intersections, { "INT-001": { density: 0.9, updatedAt: NOW - 91_000 } }, NOW);
  expect(items.map((i) => i.colour)).toEqual(["stale", "stale"]);
  expect(items[0].label).toBe("No recent data");
});

test("accepts Firestore Timestamps and sorts the busiest intersection first", () => {
  const ts = { toMillis: () => NOW - 1_000 };
  const items = buildMapItems(intersections, { "INT-001": { density: 0.3, updatedAt: ts }, "INT-002": fresh(0.8) }, NOW);
  expect(items.map((i) => [i.id, i.colour])).toEqual([["INT-002", "heavy"], ["INT-001", "normal"]]);
  expect(items[0].label).toBe("80% · Heavy");
});

test("map page lists every intersection and places a marker for each (DM-01)", () => {
  render(<MapPage data={{ intersections, states: {}, error: null }} />);
  expect(screen.getByText("Intersections (2)")).toBeInTheDocument();
  expect(screen.getByTestId("map").children).toHaveLength(2);
  expect(screen.getByText("Akbar Chowk")).toBeInTheDocument();
});

test("selecting an intersection in the list highlights its marker", () => {
  render(<MapPage data={{ intersections, states: {}, error: null }} />);
  fireEvent.click(screen.getByText("Doctors Hospital Chowk"));
  expect(screen.getByText("INT-002", { selector: "li" })).toHaveAttribute("data-selected", "true");
});

test("list shows live density labels and the legend", () => {
  render(<MapPage now={NOW} data={{ intersections, states: { "INT-001": fresh(0.55) }, error: null }} />);
  expect(screen.getByText("INT-001 · 55% · Moderate")).toBeInTheDocument();
  expect(screen.getByLabelText("Legend")).toHaveTextContent("Severe");
});

test("selected intersection shows vehicles by type and per-lane metrics (VD-02)", () => {
  const state = { ...fresh(0.55), classCounts: { car: 7, bus: 1, autoRickshaw: 2 },
    lanes: { N1: { count: 5, queue: 2, density: 0.62, colour: "amber" }, E1: { count: 3, queue: 0, density: 0.3, colour: "green" } } };
  render(<MapPage now={NOW} data={{ intersections, states: { "INT-001": state }, error: null }} />);
  fireEvent.click(screen.getByText("Akbar Chowk"));
  const summary = screen.getByLabelText("Intersection summary");
  expect(summary).toHaveTextContent("Cars7");
  expect(summary).toHaveTextContent("Auto rickshaws2");
  expect(summary).toHaveTextContent("Motorcycles0");
  expect(summary).toHaveTextContent("N152");
  expect(summary).toHaveTextContent("62%");
});

test("selected intersection links to its detail view", () => {
  render(<MapPage data={{ intersections, states: {}, error: null }} />);
  fireEvent.click(screen.getByText("Akbar Chowk"));
  expect(screen.getByText(/Open detail view/)).toHaveAttribute("href", "/intersections/INT-001");
});

test("shows an error when live data cannot be loaded", () => {
  render(<MapPage data={{ intersections: [], states: {}, error: "permission-denied" }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("permission-denied");
});

test("area filter shows only that area's intersections on the map and in the list", () => {
  const city = [
    { id: "INT-001", name: "Akbar Chowk", area: "Johar Town", location: { lat: 31.48, lng: 74.29 } },
    { id: "INT-007", name: "Liberty Chowk", area: "Gulberg", location: { lat: 31.51, lng: 74.34 } },
    { id: "INT-016", name: "DHA Y-Block", area: "DHA", location: { lat: 31.47, lng: 74.38 } },
  ];
  render(<MapPage data={{ intersections: city, states: {}, error: null }} now={NOW} />);
  expect(screen.getByText("Intersections (3)")).toBeInTheDocument();
  expect([...screen.getByLabelText("Area").options].map((o) => o.textContent)).toEqual(["All areas", "DHA", "Gulberg", "Johar Town"]);
  fireEvent.change(screen.getByLabelText("Area"), { target: { value: "Gulberg" } });
  expect(screen.getByText("Intersections (1)")).toBeInTheDocument();
  expect(screen.getByTestId("map")).toHaveTextContent("INT-007");
  expect(screen.getByTestId("map")).not.toHaveTextContent("INT-001");
  expect(screen.getByRole("button", { name: /Liberty Chowk/ })).toHaveTextContent("Gulberg");
});

test("updatedAt as an ISO string (Amplify Data) counts as fresh data", () => {
  const now = Date.parse("2027-01-02T10:00:00Z");
  const [item] = buildMapItems([{ id: "INT-001", name: "A", location: { lat: 1, lng: 2 } }],
    { "INT-001": { density: 0.5, updatedAt: "2027-01-02T09:59:30.000Z" } }, now);
  expect(item.colour).toBe("moderate");
});
