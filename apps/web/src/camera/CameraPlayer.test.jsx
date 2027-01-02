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
