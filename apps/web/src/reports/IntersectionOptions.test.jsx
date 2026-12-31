import { render } from "@testing-library/react";
import IntersectionOptions from "./IntersectionOptions.jsx";

test("intersections are grouped by area; a single area needs no groups", () => {
  const { container, rerender } = render(<select><IntersectionOptions intersections={[
    { id: "INT-007", name: "Liberty Chowk", area: "Gulberg" }, { id: "INT-001", name: "Akbar Chowk", area: "Johar Town" },
    { id: "INT-008", name: "Hussain Chowk", area: "Gulberg" }]} /></select>);
  const groups = [...container.querySelectorAll("optgroup")];
  expect(groups.map((g) => g.label)).toEqual(["Gulberg", "Johar Town"]);
  expect([...groups[0].querySelectorAll("option")].map((o) => o.value)).toEqual(["INT-007", "INT-008"]);
  rerender(<select><IntersectionOptions intersections={[{ id: "INT-001", name: "Akbar Chowk" }]} /></select>);
  expect(container.querySelectorAll("optgroup")).toHaveLength(0);
  expect(container.querySelector("option").textContent).toBe("INT-001 - Akbar Chowk");
});
