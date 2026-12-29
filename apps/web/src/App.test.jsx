import { render, screen } from "@testing-library/react";
import App from "./App.jsx";

test("renders the TOS title", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: "Traffic Optimization System" })).toBeTruthy();
});
