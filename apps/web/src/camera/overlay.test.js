import { frameAt, frameDetections, groupOf, statsAt } from "./overlay.js";

const data = {
  fps: 10, frameCount: 4, countLineY: 0.6,
  classes: ["car", "motorcycle", "bus", "truck", "auto rickshaw", "ambulance", "fire engine", "police vehicle"],
  frames: [
    [[1, 0, 80, 100, 100, 100, 100]],
    [[1, 0, 82, 100, 150, 100, 100], [2, 2, 60, 500, 500, 200, 200]],
    [[2, 2, 64, 500, 520, 200, 200], [3, 5, 55, 0, 0, 50, 50]],
    [],
  ],
  crossings: [{ frame: 2, track: 2, cls: 2 }],
};

test("maps playback time to the clip frame and wraps on loop", () => {
  expect(frameAt(0, data)).toBe(0);
  expect(frameAt(0.25, data)).toBe(2);
  expect(frameAt(0.45, data)).toBe(0);          // 4.5 frames -> wraps to frame 0 of the next loop
});

test("scales detections to the displayed size", () => {
  expect(frameDetections(data, 1, 640, 360)[1]).toMatchObject({ track: 2, cls: "bus", group: "bus", conf: 60, x: 320, y: 180, w: 128, h: 72 });
});

test("groups emergency classes and unknown classes", () => {
  expect(groupOf("ambulance")).toBe("emergency");
  expect(groupOf("auto rickshaw")).toBe("other");
  expect(groupOf("truck")).toBe("truck");
});

test("statistics at a frame: now in frame, unique tracks so far, crossings and emergency flag", () => {
  const s = statsAt(data, 2);
  expect(s).toMatchObject({ inFrame: 2, activeTracks: 2, meanConfidence: 60, emergencyInFrame: true, uniqueSoFar: 3, crossings: 1 });
  expect(s.perGroup).toMatchObject({ car: 1, bus: 1, emergency: 1 });
  expect(statsAt(data, 3).inFrame).toBe(0);
  expect(statsAt(null, 0)).toBeNull();
});
