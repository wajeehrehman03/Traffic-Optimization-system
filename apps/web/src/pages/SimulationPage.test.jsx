import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../auth/AuthContext.jsx";
import { ToastProvider } from "../ui/index.jsx";
import SimulationPage, { remaining } from "./SimulationPage.jsx";

test("remaining time is shown as m:ss", () => {
  expect(remaining(125_000, 0)).toBe("2:05");
  expect(remaining(null, 0)).toBeNull();
  expect(remaining(1000, 5000)).toBe("0:00");
});

test("REPORTER sees the controls disabled; scenarios need Demo Mode running", () => {
  render(<MemoryRouter><AuthContext.Provider value={{ profile: { role: "REPORTER" }, getToken: async () => "t" }}>
    <ToastProvider><SimulationPage /></ToastProvider></AuthContext.Provider></MemoryRouter>);
  expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Emergency vehicle/ })).toBeDisabled();
  expect(screen.getByText("Stopped")).toBeInTheDocument();
});
