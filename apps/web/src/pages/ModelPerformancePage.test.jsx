import { render, screen } from "@testing-library/react";
import ModelPerformancePage from "./ModelPerformancePage.jsx";

test("shows the measured validation results and marks what was not measured (KAN-185)", () => {
  render(<ModelPerformancePage />);
  expect(screen.getByText("0.539")).toBeInTheDocument();                 // YOLOE-11S mAP50 from report-480-0.json
  expect(screen.getByText("Not measured")).toBeInTheDocument();          // mAP50-95
  expect(screen.getByRole("table", { name: "Confusion matrix" })).toHaveTextContent("1,595");
  expect(screen.getByText("Live inference measurements")).toBeInTheDocument();
  expect(screen.getByText("Simulated demo statistics")).toBeInTheDocument();
});
