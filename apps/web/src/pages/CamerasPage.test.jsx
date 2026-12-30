import { fireEvent, render, screen } from "@testing-library/react";
import { CamerasView } from "./CamerasPage.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

const intersections = [{ id: "INT-001", name: "Akbar Chowk" }];
const cameras = [{ id: "CAM-001-N", intersectionId: "INT-001", approach: "N", rtspHost: "10.0.5.21/stream1", status: "ACTIVE", calibration: { status: "UNCALIBRATED" } }];

function fill(onRegister, url) {
  render(<CamerasView cameras={cameras} intersections={intersections} onRegister={onRegister} />);
  fireEvent.change(screen.getByLabelText("Intersection"), { target: { value: "INT-001" } });
  fireEvent.change(screen.getByLabelText("RTSP address"), { target: { value: url } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

test("lists registered cameras with status", () => {
  render(<CamerasView cameras={cameras} intersections={intersections} onRegister={vi.fn()} />);
  expect(screen.getByText("CAM-001-N")).toBeInTheDocument();
  expect(screen.getByText("ACTIVE")).toBeInTheDocument();
});

test("registers a camera and warns when credentials were removed (TID3)", async () => {
  const onRegister = vi.fn().mockResolvedValue({ id: "CAM-001-E", credentialsStripped: true });
  fill(onRegister, "rtsp://u:p@10.0.5.22/stream1");
  expect(await screen.findByRole("status")).toHaveTextContent("Registered CAM-001-E (PENDING). Credentials were removed");
  expect(onRegister).toHaveBeenCalledWith({ intersectionId: "INT-001", approach: "N", rtspUrl: "rtsp://u:p@10.0.5.22/stream1" });
});

test("shows 'Invalid RTSP address' when the API rejects the address (TID4)", async () => {
  fill(vi.fn().mockRejectedValue({ code: "invalid_rtsp" }), "http//camera-1");
  expect(await screen.findByRole("alert")).toHaveTextContent("Invalid RTSP address");
});
