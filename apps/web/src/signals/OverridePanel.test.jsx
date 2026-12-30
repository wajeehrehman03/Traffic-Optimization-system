import { fireEvent, render, screen } from "@testing-library/react";
import { OverrideView } from "./OverridePanel.jsx";

const NOW = 5_000_000;
const intersection = { id: "INT-001", name: "Akbar Chowk" };
const adaptive = { phase: "NS", mode: "ADAPTIVE", greenEndsAt: NOW + 10_000, yellowSec: 3, allRedSec: 2 };

test("asks for confirmation before sending an override with the chosen phase, duration and reason", async () => {
  const onSend = vi.fn().mockResolvedValue({});
  render(<OverrideView intersection={intersection} signal={adaptive} now={NOW} onSend={onSend} />);
  fireEvent.click(screen.getByRole("button", { name: "East-West green" }));
  fireEvent.change(screen.getByLabelText("Duration"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "accident clearance" } });
  fireEvent.click(screen.getByRole("button", { name: "Override" }));
  expect(onSend).not.toHaveBeenCalled();
  expect(screen.getByRole("alertdialog")).toHaveTextContent("Hold East-West green at Akbar Chowk for 10 min?");
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Override sent");
  expect(onSend).toHaveBeenCalledWith("override", { phase: "EW", durationSec: 600, reason: "accident clearance" });
});

test("cancel sends nothing", () => {
  const onSend = vi.fn();
  render(<OverrideView intersection={intersection} signal={adaptive} now={NOW} onSend={onSend} />);
  fireEvent.click(screen.getByRole("button", { name: "Override" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onSend).not.toHaveBeenCalled();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("an active override shows the release countdown and can be released now (TID18)", async () => {
  const onSend = vi.fn().mockResolvedValue({});
  const manual = { phase: "EW", mode: "MANUAL", greenEndsAt: NOW + 125_000, yellowSec: 3, allRedSec: 2 };
  render(<OverrideView intersection={intersection} signal={manual} now={NOW} onSend={onSend} />);
  expect(screen.getByRole("status")).toHaveTextContent("Manual override active: EW green, releases in 2:05");
  fireEvent.click(screen.getByRole("button", { name: "Release now" }));
  expect(onSend).toHaveBeenCalledWith("release", {});
});

test("shows why a command was refused", async () => {
  render(<OverrideView intersection={intersection} signal={adaptive} now={NOW} onSend={vi.fn().mockRejectedValue({ code: "forbidden" })} />);
  fireEvent.click(screen.getByRole("button", { name: "Override" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Only operators and administrators can override.");
});
