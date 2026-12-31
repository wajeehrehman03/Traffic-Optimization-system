import { fireEvent, render, screen } from "@testing-library/react";
import { CameraViewsList } from "./CameraViews.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));
vi.mock("./LivePreview.jsx", () => ({ default: ({ camera }) => <p>preview {camera.id}</p> }));

const cameras = [
  { id: "CAM-001-N", approach: "N", status: "ACTIVE" },
  { id: "CAM-001-E", approach: "E", status: "PENDING" },
];

test("opens and closes the live view of an active camera", () => {
  render(<CameraViewsList cameras={cameras} />);
  fireEvent.click(screen.getByText(/Live view N/));
  expect(screen.getByText("preview CAM-001-N")).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Close N/));
  expect(screen.queryByText("preview CAM-001-N")).toBeNull();
});

test("cameras that are not ACTIVE cannot be opened", () => {
  render(<CameraViewsList cameras={cameras} />);
  expect(screen.getByText(/Live view E/)).toBeDisabled();
});

test("demo cameras open a camera view even before their first heartbeat", () => {
  render(<CameraViewsList cameras={[{ id: "CAM-007-N", approach: "N", status: "PENDING", scheme: "demo", demoVideo: "clip.mp4" }]} />);
  fireEvent.click(screen.getByText(/Camera view N/));
  expect(screen.getByText("preview CAM-007-N")).toBeInTheDocument();
});

test("says when no cameras are registered", () => {
  render(<CameraViewsList cameras={[]} />);
  expect(screen.getByText("No cameras registered for this intersection.")).toBeInTheDocument();
});
