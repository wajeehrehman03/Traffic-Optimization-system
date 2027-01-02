import { render, screen } from "@testing-library/react";
import SignalPanel from "./SignalPanel.jsx";
import { signalStage } from "./signalModel.js";

const T0 = 1_000_000;
const signal = { phase: "NS", mode: "FIXED_FALLBACK", greenStart: T0, greenEndsAt: T0 + 30_000, yellowSec: 3, allRedSec: 2 };

test.each([
  [T0 + 1_000, "GREEN", 29, "GREEN", "RED"],
  [T0 + 29_100, "GREEN", 1, "GREEN", "RED"],
  [T0 + 30_000, "YELLOW", 3, "YELLOW", "RED"],
  [T0 + 33_500, "ALL_RED", 2, "RED", "RED"],
])("at %i the stage is %s with %i s left", (now, stage, left, ns, ew) => {
  const s = signalStage(signal, now);
  expect(s).toMatchObject({ stage, remainingSec: left });
  expect([s.approaches.N, s.approaches.S, s.approaches.E, s.approaches.W]).toEqual([ns, ns, ew, ew]);
});

test("after clearance without a new event the panel waits and shows everything red", () => {
  const s = signalStage(signal, T0 + 40_000);
  expect(s).toMatchObject({ stage: "WAITING", remainingSec: null, staleSec: 5 });
  expect(Object.values(s.approaches)).toEqual(["RED", "RED", "RED", "RED"]);
});

test("accepts Firestore Timestamps and handles missing data", () => {
  const ts = { ...signal, greenEndsAt: { toMillis: () => T0 + 10_000 } };
  expect(signalStage(ts, T0).remainingSec).toBe(10);
  expect(signalStage(null, T0)).toBeNull();
  expect(signalStage({ phase: "NS" }, T0)).toBeNull();
});

test("panel shows lamps per approach, mode and countdown", () => {
  render(<SignalPanel signal={{ ...signal, phase: "EW", mode: "ADAPTIVE" }} now={T0 + 12_000} />);
  expect(screen.getByLabelText("Remaining")).toHaveTextContent("EW GREEN · 18 s");
  expect(screen.getByText(/Adaptive/)).toBeInTheDocument();
  expect(document.querySelector('[data-approach="E"]').dataset.light).toBe("GREEN");
  expect(document.querySelector('[data-approach="N"]').dataset.light).toBe("RED");
});

test("panel says when there is no signal data", () => {
  render(<SignalPanel signal={undefined} now={T0} />);
  expect(screen.getByText("No signal data for this intersection.")).toBeInTheDocument();
});

test("accepts ISO strings (Amplify Data signal field)", () => {
  const iso = { ...signal, greenStart: new Date(T0).toISOString(), greenEndsAt: new Date(T0 + 30_000).toISOString() };
  expect(signalStage(iso, T0 + 1_000)).toMatchObject({ stage: "GREEN", remainingSec: 29 });
});

test("a green announced ahead of time: the other phase finishes green, yellow, all-red first", () => {
  const next = { ...signal, phase: "NS", greenStart: T0 + 12_000, greenEndsAt: T0 + 42_000 };
  expect(signalStage(next, T0)).toMatchObject({ phase: "EW", stage: "GREEN", remainingSec: 7 });
  expect(signalStage(next, T0 + 8_000)).toMatchObject({ phase: "EW", stage: "YELLOW", remainingSec: 2 });
  const red = signalStage(next, T0 + 11_000);
  expect(red).toMatchObject({ stage: "ALL_RED", remainingSec: 1 });
  expect(Object.values(red.approaches)).toEqual(["RED", "RED", "RED", "RED"]);
  expect(signalStage(next, T0 + 13_000)).toMatchObject({ phase: "NS", stage: "GREEN" });
});
