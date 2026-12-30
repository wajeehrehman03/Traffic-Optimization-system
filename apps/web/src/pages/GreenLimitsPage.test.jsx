import { fireEvent, render, screen, within } from "@testing-library/react";
import { GreenLimitsView } from "./GreenLimitsPage.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

const intersections = [{ id: "INT-001", name: "Akbar Chowk", minGreenSec: 12, maxGreenSec: 50 }, { id: "INT-002", name: "Khokhar Chowk" }];

test("shows current limits with defaults for unset intersections", () => {
  render(<GreenLimitsView intersections={intersections} onSave={vi.fn()} />);
  const row1 = within(screen.getByLabelText("Limits for INT-001"));
  expect(row1.getByLabelText("Min (s)")).toHaveValue(12);
  expect(within(screen.getByLabelText("Limits for INT-002")).getByLabelText("Max (s)")).toHaveValue(60);
});

test("saves new limits as numbers", async () => {
  const onSave = vi.fn().mockResolvedValue({});
  render(<GreenLimitsView intersections={intersections} onSave={onSave} />);
  const row = within(screen.getByLabelText("Limits for INT-001"));
  fireEvent.change(row.getByLabelText("Min (s)"), { target: { value: "15" } });
  fireEvent.click(row.getByRole("button", { name: "Save" }));
  expect(await row.findByRole("status")).toHaveTextContent("Saved");
  expect(onSave).toHaveBeenCalledWith("INT-001", { minGreenSec: 15, maxGreenSec: 50 });
});

test("explains a rejected change", async () => {
  render(<GreenLimitsView intersections={intersections} onSave={vi.fn().mockRejectedValue({ code: "min_not_below_max" })} />);
  const row = within(screen.getByLabelText("Limits for INT-002"));
  fireEvent.click(row.getByRole("button", { name: "Save" }));
  expect(await row.findByRole("alert")).toHaveTextContent("Minimum green must be less than maximum green.");
});
