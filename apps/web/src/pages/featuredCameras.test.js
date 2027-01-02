import { vi } from "vitest";

vi.mock("../data.js", () => ({ byId: () => 0, watch: () => () => {}, watchOne: () => () => {}, API_BASE: "" }));
import { featuredCameras } from "./OverviewPage.jsx";

test("Overview previews: emergency camera first, then other scenarios, never the same clip twice (KAN-205)", () => {
  const cams = [{ id: "CAM-001-N", demoVideo: "a", demoScenario: "normal" }, { id: "CAM-002-N", demoVideo: "b", demoScenario: "heavy" },
    { id: "CAM-003-N", demoVideo: "b", demoScenario: "heavy" }, { id: "CAM-007-N", demoVideo: "f", demoScenario: "emergency" },
    { id: "CAM-009-N", demoVideo: "n", demoScenario: "night" }];
  expect(featuredCameras(cams).map((c) => c.id)).toEqual(["CAM-007-N", "CAM-002-N", "CAM-009-N"]);
  expect(featuredCameras([{ id: "X", demoVideo: "a" }, { id: "Y", demoVideo: "a" }, { id: "Z", demoVideo: "c" }]).map((c) => c.id)).toEqual(["X", "Z"]);
});
