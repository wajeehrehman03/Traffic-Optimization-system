import { vi } from "vitest";

vi.mock("../data.js", () => ({ byId: () => 0, watch: () => () => {}, watchOne: () => () => {} }));
vi.mock("../map/useTrafficData.js", () => ({ useTrafficData: () => ({ intersections: [], states: {} }) }));
import { cameraHealth } from "./ControlRoomPage.jsx";

test("a failure report wins over the demo feed label (KAN-201)", () => {
  const demo = { scheme: "demo", demoVideo: "demo/videos/a.mp4" };
  expect(cameraHealth({ ...demo, status: "ACTIVE" })).toEqual(["demo", "Demo feed"]);
  expect(cameraHealth({ ...demo, status: "OFFLINE" })).toEqual(["crit", "Offline"]);
  expect(cameraHealth({ status: "PENDING" })).toEqual(["warn", "Pending"]);
});
