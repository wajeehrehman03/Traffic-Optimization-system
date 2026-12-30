import { act, render, screen } from "@testing-library/react";
import { AuthContext } from "../auth/AuthContext.jsx";

const listeners = {};
vi.mock("../firebase.js", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_db, col, id) => `${col}/${id}`,
  onSnapshot: (path, cb) => { listeners[path] = cb; return () => { delete listeners[path]; }; },
}));
const apiFetch = vi.fn().mockResolvedValue({});
vi.mock("../api.js", () => ({ apiFetch: (...a) => apiFetch(...a) }));

const { default: LivePreview, PreviewFrame, previewAge, RENEW_MS } = await import("./LivePreview.jsx");

const auth = { getToken: vi.fn().mockResolvedValue("tok") };
const mount = () => render(<AuthContext.Provider value={auth}><LivePreview cameraId="CAM-001-N" /></AuthContext.Provider>);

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

test("requests the preview on open, renews it, listens to the frame and stops on close", async () => {
  const view = mount();
  await act(async () => {});
  expect(apiFetch).toHaveBeenCalledWith("/cameras/CAM-001-N/preview", { method: "POST", token: "tok", body: { action: "start" } });
  expect(screen.getByText("Waiting for the camera...")).toBeInTheDocument();

  act(() => listeners["cameraPreviews/CAM-001-N"]({ data: () => ({ jpeg: "BBBB", vehicles: 2, capturedAt: Date.now() }) }));
  expect(screen.getByAltText("Annotated live view of CAM-001-N")).toBeInTheDocument();

  await act(async () => { vi.advanceTimersByTime(RENEW_MS); });
  expect(apiFetch.mock.calls.filter(([, o]) => o.body.action === "start")).toHaveLength(2);

  view.unmount();
  await act(async () => {});
  expect(apiFetch).toHaveBeenLastCalledWith("/cameras/CAM-001-N/preview", { method: "POST", token: "tok", body: { action: "stop" } });
  expect(listeners["cameraPreviews/CAM-001-N"]).toBeUndefined();
});
