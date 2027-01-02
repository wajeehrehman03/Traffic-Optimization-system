import { detectionsKey, mediaUrl } from "./media.js";

test("storage keys are served from the site's /media path; URLs pass through", () => {
  expect(mediaUrl("demo/videos/mixkit-57-360.mp4")).toBe("/media/videos/mixkit-57-360.mp4");
  expect(mediaUrl("https://assets.mixkit.co/videos/57/57-360.mp4")).toBe("https://assets.mixkit.co/videos/57/57-360.mp4");
  expect(mediaUrl(null)).toBeNull();
});

test("detections live next to the clip under demo/detections", () => {
  expect(detectionsKey("demo/videos/mixkit-57-360.mp4")).toBe("demo/detections/mixkit-57-360.detections.json");
  expect(detectionsKey("https://x/y.mp4")).toBeNull();
});
