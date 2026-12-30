import { fireEvent, render, screen } from "@testing-library/react";
import { SettingsView } from "./SettingsPage.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

test("shows current values, defaults and who changed them last", () => {
  render(<SettingsView settings={{ emergencyThreshold: 0.6, updatedBy: "admin1", updatedAt: Date.parse("2026-12-30T10:00:00Z") }} onSave={vi.fn()} />);
  expect(screen.getByLabelText(/Confidence threshold/)).toHaveValue(0.6);
  expect(screen.getByLabelText(/Confirmation frames/)).toHaveValue(3);
  expect(screen.getByLabelText("Last change")).toHaveTextContent("30/12/2026, 15:00:00 by admin1");
});

test("saves numbers and confirms", async () => {
  const onSave = vi.fn().mockResolvedValue({});
  render(<SettingsView settings={{}} onSave={onSave} />);
  fireEvent.change(screen.getByLabelText(/Confidence threshold/), { target: { value: "0.6" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Saved");
  expect(onSave).toHaveBeenCalledWith({ emergencyThreshold: 0.6, emergencyFrames: 3 });
});

test("explains an out-of-range value", async () => {
  render(<SettingsView settings={{}} onSave={vi.fn().mockRejectedValue({ code: "invalid_threshold" })} />);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("between 0.30 and 0.95");
});
