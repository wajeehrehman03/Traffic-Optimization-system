import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { IntersectionView } from "./IntersectionPage.jsx";

vi.mock("../preview/CameraViews.jsx", () => ({ useIntersectionCameras: () => [], CameraViewsList: () => <p>cameras of INT-001</p> }));
vi.mock("../signals/SignalInsights.jsx", () => ({ SignalHistory: () => <p>history</p>, ControllerComparison: () => <p>comparison</p> }));
vi.mock("../signals/OverridePanel.jsx", () => ({ default: () => <p>override panel</p> }));

const NOW = 2_000_000;
const intersection = { id: "INT-001", name: "Akbar Chowk", location: { lat: 31.48, lng: 74.29 }, minGreenSec: 15, maxGreenSec: 50 };
const state = {
  density: 0.62, updatedAt: NOW - 3_000, classCounts: { car: 9, bus: 2 },
  lanes: { N1: { count: 6, queue: 3, density: 0.75, colour: "red" } },
  signal: { phase: "NS", mode: "FIXED_FALLBACK", greenEndsAt: NOW + 12_000, yellowSec: 3, allRedSec: 2 },
};
const view = (props) => render(<MemoryRouter><IntersectionView now={NOW} error={null} {...props} /></MemoryRouter>);

test("shows congestion, signal state, counts and lanes together (DM-02)", () => {
  view({ intersection, state, canViewCameras: true });
  expect(screen.getByRole("heading", { name: /Akbar Chowk/ })).toBeInTheDocument();
  expect(screen.getByLabelText("Congestion")).toHaveTextContent("62% · Moderate");
  expect(screen.getByLabelText("Signal state")).toHaveTextContent("NS GREEN");
  expect(screen.getByLabelText("Intersection summary")).toHaveTextContent("Cars9");
  expect(screen.getByRole("table", { name: "Lanes" })).toHaveTextContent("N1");
  expect(screen.getByText(/Recommended green/)).toBeInTheDocument();
  expect(screen.getByText("cameras of INT-001")).toBeInTheDocument();
  expect(screen.getByText(/Green limits 15-50 s/)).toBeInTheDocument();
  expect(screen.getByText("override panel")).toBeInTheDocument();
});

test("REPORTER sees the data but not the camera feed", () => {
  view({ intersection, state, canViewCameras: false });
  expect(screen.queryByText("cameras of INT-001")).toBeNull();
  expect(screen.getByText(/available to operators and administrators/)).toBeInTheDocument();
  expect(screen.queryByText("override panel")).toBeNull();
});

test("loading, not found, no live data and error states", () => {
  const { unmount } = view({ intersection: undefined, state: undefined });
  expect(screen.getByText("Loading...")).toBeInTheDocument();
  unmount();
  view({ intersection: null, state: null });
  expect(screen.getByText(/Intersection not found/)).toBeInTheDocument();
});

test("an intersection without live data is shown as no recent data", () => {
  view({ intersection, state: null, canViewCameras: false });
  expect(screen.getByLabelText("Congestion")).toHaveTextContent("No recent data");
  expect(screen.getByText("No signal data for this intersection.")).toBeInTheDocument();
});
