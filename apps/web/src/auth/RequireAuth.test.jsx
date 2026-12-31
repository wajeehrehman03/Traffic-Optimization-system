import { act, render, screen } from "@testing-library/react";
import { SessionLoading } from "./RequireAuth.jsx";

test("shows Loading first and a retry hint when the session check takes longer than 10 s", () => {
  vi.useFakeTimers();
  render(<SessionLoading />);
  expect(screen.getByText("Loading...")).toBeInTheDocument();
  act(() => { vi.advanceTimersByTime(10_000); });
  expect(screen.getByRole("alert")).toHaveTextContent("Still connecting to the sign-in service");
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  vi.useRealTimers();
});
