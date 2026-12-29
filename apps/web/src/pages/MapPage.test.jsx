import { fireEvent, render, screen } from "@testing-library/react";
import MapPage from "./MapPage.jsx";
import { buildMapItems } from "../map/mapModel.js";

// Leaflet needs a real browser; render markers as a plain list instead.
vi.mock("../map/CityMap.jsx", () => ({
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

test("shows an error when live data cannot be loaded", () => {
  render(<MapPage data={{ intersections: [], states: {}, error: "permission-denied" }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("permission-denied");
});
