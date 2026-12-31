import { render, screen } from "@testing-library/react";
import DemoBadge, { isDemo } from "./DemoBadge.jsx";

test("only data from demo-* workers is badged", () => {
  expect(isDemo("demo-feed")).toBe(true);
  expect(isDemo("laptop-1")).toBe(false);
  expect(isDemo(undefined)).toBe(false);
  const { rerender } = render(<DemoBadge workerId="demo-scenario" />);
  expect(screen.getByText("Demo")).toHaveAttribute("title", "Simulated demo data");
  rerender(<DemoBadge workerId="colab-1" />);
  expect(screen.queryByText("Demo")).toBeNull();
});
