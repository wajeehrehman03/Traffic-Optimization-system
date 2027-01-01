import { act, render, screen } from "@testing-library/react";
import { AuthContext } from "../auth/AuthContext.jsx";

const { frames, getOne } = vi.hoisted(() => {
  const frames = {};
  return { frames, getOne: vi.fn(async (model, id) => frames[`${model}/${id}`] ?? null) };
});
vi.mock("../data.js", () => ({ getOne }));
const apiFetch = vi.fn().mockResolvedValue({});
vi.mock("../api.js", () => ({ apiFetch: (...a) => apiFetch(...a) }));

const { default: LivePreview, PreviewFrame, previewAge, RENEW_MS, POLL_MS } = await import("./LivePreview.jsx");

const auth = { getToken: vi.fn().mockResolvedValue("tok") };
const mount = () => render(<AuthContext.Provider value={auth}><LivePreview camera={{ id: "CAM-001-N", status: "ACTIVE" }} /></AuthContext.Provider>);

beforeEach(() => { apiFetch.mockClear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

test("previewAge in seconds", () => {
  expect(previewAge(1000, 3500)).toBe(2.5);
  expect(previewAge(null, 3500)).toBeNull();
});

test("shows the annotated frame with vehicle count and age (TID10)", () => {
  render(<PreviewFrame cameraId="CAM-001-N" now={10_000} preview={{ jpeg: "AAAA", vehicles: 6, capturedAt: 8_000 }} />);
  expect(screen.getByAltText("Annotated live view of CAM-001-N")).toHaveAttribute("src", "data:image/jpeg;base64,AAAA");
  expect(screen.getByText(/6 vehicles · 2.0 s ago/)).toBeInTheDocument();
});

test("flags a preview older than 4 s as delayed", () => {
  render(<PreviewFrame cameraId="CAM-001-N" now={20_000} preview={{ jpeg: "AAAA", capturedAt: { toMillis: () => 14_000 } }} />);
  expect(screen.getByText(/6.0 s ago \(delayed\)/)).toBeInTheDocument();
});

test("requests the preview on open, renews it, polls the frame and stops on close", async () => {
  const view = mount();
  await act(async () => {});
  expect(apiFetch).toHaveBeenCalledWith("/cameras/CAM-001-N/preview", { method: "POST", token: "tok", body: { action: "start" } });
  expect(screen.getByText("Waiting for the camera...")).toBeInTheDocument();

  frames["CameraPreview/CAM-001-N"] = { jpeg: "BBBB", vehicles: 2, capturedAt: Date.now() };
  await act(async () => { vi.advanceTimersByTime(POLL_MS); });
  expect(getOne).toHaveBeenCalledWith("CameraPreview", "CAM-001-N");
  expect(screen.getByAltText("Annotated live view of CAM-001-N")).toBeInTheDocument();

  await act(async () => { vi.advanceTimersByTime(RENEW_MS); });
  expect(apiFetch.mock.calls.filter(([, o]) => o.body.action === "start")).toHaveLength(2);

  view.unmount();
  await act(async () => {});
  expect(apiFetch).toHaveBeenLastCalledWith("/cameras/CAM-001-N/preview", { method: "POST", token: "tok", body: { action: "stop" } });
  const polls = getOne.mock.calls.length;
  await act(async () => { vi.advanceTimersByTime(5 * POLL_MS); });
  expect(getOne.mock.calls.length).toBe(polls);                            // polling stopped
});

const CLIP = "https://assets.mixkit.co/videos/57/57-360.mp4";

test("demo cameras play their stock clip with a 'Demo video' label and never request live frames", async () => {
  render(<AuthContext.Provider value={auth}><LivePreview camera={{ id: "CAM-007-N", scheme: "demo", demoVideo: CLIP }} /></AuthContext.Provider>);
  const video = screen.getByLabelText("Demo video for CAM-007-N");
  expect(video).toHaveAttribute("src", CLIP);
  expect(video).toHaveAttribute("loop");
  expect(screen.getByText("Demo video")).toBeInTheDocument();
  expect(screen.getByText(/not a live camera feed/)).toBeInTheDocument();
  await act(async () => { await Promise.resolve(); });
  expect(apiFetch).not.toHaveBeenCalled();
});

test("a real camera without frames falls back to its demo clip after 8 s", async () => {
  render(<AuthContext.Provider value={auth}><LivePreview camera={{ id: "CAM-001-N", status: "ACTIVE", demoVideo: CLIP }} /></AuthContext.Provider>);
  expect(screen.getByText("Waiting for the camera...")).toBeInTheDocument();
  await act(async () => { vi.advanceTimersByTime(9_000); });
  expect(screen.getByLabelText("Demo video for CAM-001-N")).toBeInTheDocument();
  expect(screen.getByText(/camera offline/)).toBeInTheDocument();
});
