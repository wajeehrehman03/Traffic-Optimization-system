import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { assignClips, planUploads } from "../../../scripts/upload-demo-media.mjs";

test("uploads each clip with its detections file under demo/ (KAN-180)", () => {
  const dir = mkdtempSync(join(tmpdir(), "tos-media-"));
  mkdirSync(join(dir, "detections"));
  writeFileSync(join(dir, "b.mp4"), "");
  writeFileSync(join(dir, "a.mp4"), "");
  writeFileSync(join(dir, "detections", "a.detections.json"), "{}");
  expect(planUploads(dir).map((u) => [u.key, u.type])).toEqual([
    ["demo/videos/a.mp4", "video/mp4"], ["demo/detections/a.detections.json", "application/json"], ["demo/videos/b.mp4", "video/mp4"]]);
});

test("demo cameras get the clips round-robin in id order", () => {
  expect(assignClips(["CAM-003-N", "CAM-001-N", "CAM-002-N"], ["demo/videos/a.mp4", "demo/videos/b.mp4"])).toEqual([
    { id: "CAM-001-N", demoVideo: "demo/videos/a.mp4" }, { id: "CAM-002-N", demoVideo: "demo/videos/b.mp4" },
    { id: "CAM-003-N", demoVideo: "demo/videos/a.mp4" }]);
});

test("scenario file pins clips to cameras; the rest keep the round-robin clip (KAN-205)", () => {
  const out = assignClips(["CAM-002-N", "CAM-001-N"], ["demo/videos/a.mp4", "demo/videos/b.mp4"],
    { "CAM-002-N": { clip: "fire-360.mp4", scenario: "emergency" } });
  expect(out).toEqual([{ id: "CAM-001-N", demoVideo: "demo/videos/a.mp4" },
    { id: "CAM-002-N", demoVideo: "demo/videos/fire-360.mp4", demoScenario: "emergency" }]);
});
