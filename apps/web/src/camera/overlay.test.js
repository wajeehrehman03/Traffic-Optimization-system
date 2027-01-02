import { confirmedEmergencies, frameAt, frameDetections, groupOf, statsAt } from "./overlay.js";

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
  // the ambulance box is a single frame at 55 %: a candidate, not a confirmed emergency (needs 3 frames by default)
  expect(s).toMatchObject({ inFrame: 2, activeTracks: 2, meanConfidence: 60, emergencyInFrame: false, emergencyCandidates: 1, uniqueSoFar: 3, crossings: 1 });
  expect(statsAt(data, 2, { threshold: 0.5, frames: 1 })).toMatchObject({ emergencyInFrame: true, emergencyCandidates: 0 });
  expect(s.perGroup).toMatchObject({ car: 1, bus: 1, emergency: 1 });
  expect(statsAt(data, 3).inFrame).toBe(0);
  expect(statsAt(null, 0)).toBeNull();
});

test("emergency tracks are confirmed as in the worker: N consecutive frames at or above the threshold", () => {
  const clip = { ...data, frames: [[[7, 7, 60, 0, 0, 10, 10]], [[7, 7, 45, 0, 0, 10, 10]], [[7, 7, 70, 0, 0, 10, 10]],
    [[7, 7, 72, 0, 0, 10, 10]], [[7, 7, 80, 0, 0, 10, 10]], [[8, 0, 90, 0, 0, 10, 10]]], frameCount: 6 };
  expect([...confirmedEmergencies(clip)]).toEqual([[7, 4]]);            // the 45 % frame breaks the first run
  expect([...confirmedEmergencies(clip, { threshold: 0.4, frames: 3 })]).toEqual([[7, 2]]);
  expect(statsAt(clip, 3).emergencyInFrame).toBe(false);
  expect(statsAt(clip, 4).emergencyInFrame).toBe(true);
  expect(statsAt(clip, 4).emergency).toMatchObject({ track: 7, conf: 80 });            // what KAN-207 raises
  expect(statsAt(clip, 3).emergency).toBeNull();
  expect(confirmedEmergencies(null).size).toBe(0);
});
