import { fireEvent, render, screen } from "@testing-library/react";
import { ReportExportView, TYPES, exportQuery } from "./ReportExport.jsx";

vi.mock("../firebase.js", () => ({ db: {} }));

const intersections = [{ id: "INT-001", name: "Akbar Chowk" }, { id: "INT-002", name: "Kalma Chowk" }];
const form = { type: "DAILY", format: "pdf", intersectionId: "INT-001", fromDay: "2026-11-01", toDay: "2026-12-30" };

test("query covers whole Pakistan-time days of the selected range", () => {
  expect(exportQuery(form)).toBe("type=DAILY&format=pdf&intersectionId=INT-001&from=2026-10-31T19%3A00%3A00.000Z&to=2026-12-30T19%3A00%3A00.000Z");
});

test("report type, intersection, dates and format are selectable; submit downloads", () => {
  const onForm = vi.fn();
  const onDownload = vi.fn();
  render(<ReportExportView intersections={intersections} form={form} onForm={onForm} onDownload={onDownload} />);
  expect(screen.getAllByRole("option").filter((o) => Object.values(TYPES).includes(o.textContent))).toHaveLength(6);
  fireEvent.change(screen.getByLabelText("Report"), { target: { value: "MONTHLY" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-15" } });
  fireEvent.click(screen.getByLabelText("CSV"));
  expect(onForm.mock.calls).toEqual([[{ type: "MONTHLY" }], [{ toDay: "2026-12-15" }], [{ format: "csv" }]]);
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  expect(onDownload).toHaveBeenCalled();
});

test("busy state and API errors are explained", () => {
  const { rerender } = render(<ReportExportView intersections={intersections} form={form} busy />);
  expect(screen.getByRole("button", { name: "Generating..." })).toBeDisabled();
  rerender(<ReportExportView intersections={intersections} form={form} error={{ error: "range_too_long", maxDays: 31 }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("choose at most 31 days for this report");
  rerender(<ReportExportView intersections={intersections} form={form} error={{ error: "rate_limited" }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("limit of 20 reports per hour reached");
});
