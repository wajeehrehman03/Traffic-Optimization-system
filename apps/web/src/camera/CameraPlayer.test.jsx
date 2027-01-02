import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("../data.js", () => ({ watchOne: () => () => {} }));
import CameraPlayer from "./CameraPlayer.jsx";
import { PLAYBACK_RATE } from "../media.js";

test("demo clips play slower than recorded, from the site's media path", () => {
  render(<CameraPlayer camera={{ id: "CAM-007-N", demoVideo: "demo/videos/pexels-35549732-karachi-360.mp4" }} detections={null} />);
  const video = screen.getByLabelText("Camera feed CAM-007-N");
  expect(video).toHaveAttribute("src", "/media/videos/pexels-35549732-karachi-360.mp4");
  fireEvent.loadedMetadata(video);
  expect(PLAYBACK_RATE).toBeLessThan(1);
  expect(video.playbackRate).toBe(PLAYBACK_RATE);
});

test("an offline camera shows No signal instead of its clip (KAN-201)", () => {
  render(<CameraPlayer camera={{ id: "CAM-003-N", status: "OFFLINE", demoVideo: "demo/videos/pixabay-153283-kolkata-360.mp4" }} detections={null} />);
  expect(screen.queryByLabelText("Camera feed CAM-003-N")).toBeNull();
  expect(screen.getByText("No signal")).toBeInTheDocument();
});

test("a clip that fails to load shows Video unavailable and can be retried (KAN-201)", () => {
  render(<CameraPlayer camera={{ id: "CAM-004-N", status: "ACTIVE", demoVideo: "demo/videos/missing.mp4" }} detections={null} />);
  fireEvent.error(screen.getByLabelText("Camera feed CAM-004-N"));
  expect(screen.getByText("Video unavailable")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(screen.getByLabelText("Camera feed CAM-004-N")).toBeInTheDocument();
});
