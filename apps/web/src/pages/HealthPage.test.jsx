import { yesterdayKey } from "./HealthPage.jsx";

test("yesterday's summary key follows the PKT calendar (KAN-181)", () => {
  expect(yesterdayKey(Date.parse("2027-01-02T20:00:00Z"))).toBe("20270102");   // 01:00 PKT on 3 Jan
  expect(yesterdayKey(Date.parse("2027-01-02T10:00:00Z"))).toBe("20270101");
});
