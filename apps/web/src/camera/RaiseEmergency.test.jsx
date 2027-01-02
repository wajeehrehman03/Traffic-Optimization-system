import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const apiFetch = vi.fn().mockResolvedValue({});
let sim = { status: "RUNNING" };
let role = "OPERATOR";
vi.mock("../api.js", () => ({ apiFetch: (...a) => apiFetch(...a) }));
vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: () => ({ getToken: async () => "t", profile: { role } }) }));
vi.mock("../pages/SimulationPage.jsx", () => ({ useSimulation: () => sim }));
import RaiseEmergency from "./RaiseEmergency.jsx";

const camera = { id: "CAM-007-N", intersectionId: "INT-007" };
const detection = { track: 12, cls: "ambulance", conf: 71 };
const view = () => render(<MemoryRouter><RaiseEmergency camera={camera} detection={detection} /></MemoryRouter>);

test("sends the detector's class and confidence into the emergency pipeline once per track (KAN-207)", async () => {
  view();
  fireEvent.click(screen.getByRole("button", { name: "Raise emergency alert" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Emergency alert raised" })).toBeDisabled());
  expect(apiFetch).toHaveBeenCalledWith("/simulation/scenario", expect.objectContaining({ method: "POST",
    body: { type: "emergency", intersectionId: "INT-007", label: "ambulance", confidence: 0.71, source: "clip" } }));
});

test("needs Demo Mode and an operator role", () => {
  sim = { status: "STOPPED" };
  const { unmount } = view();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText(/to send demo detections/)).toBeInTheDocument();
  unmount();
  role = "REPORTER";
  view();
  expect(screen.queryByText(/Confirmed ambulance/)).toBeNull();
});
