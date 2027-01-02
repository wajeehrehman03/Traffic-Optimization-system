import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildReport, reportCsv, reportPdf } from "../src/reportFiles.js";

const H = 3_600_000;
const FROM = Date.parse("2026-11-30T19:00:00Z");            // 1 Dec 2026 00:00 PKT
const ts = (ms) => ({ toMillis: () => ms });
const hours = Array.from({ length: 72 }, (_, i) => ({ hourStartMs: FROM + i * H, vehicles: 10 + (i % 24), sumDensity: 1, samples: 4, maxQueue: i % 9,
  classCounts: { car: 8 + (i % 24), bus: 2 } }));
const days = Array.from({ length: 40 }, (_, i) => ({ dateMs: FROM + i * 86_400_000, dateKey: new Date(FROM + i * 86_400_000 + 5 * H).toISOString().slice(0, 10).replace(/-/g, ""),
  vehicles: 100 + i, maxQueue: i % 5, anomalies: i % 3, emergencies: i % 7 === 0 ? 1 : 0, classCounts: { car: 100 + i } }));
const store = {
  async hourlyAggregates(_id, f, t) { return hours.filter((h) => h.hourStartMs >= f && h.hourStartMs < t); },
  async dailyAggregates(_id, f, t) { return days.filter((d) => d.dateMs >= f && d.dateMs < t); },
  async anomalyHistory({ afterId }) {
    return afterId ? { rows: [], nextCursor: null } : { rows: [{ id: "a2", detectedAt: ts(FROM + 2 * H), laneId: "N1", type: "BREAKDOWN", rule: "stationary_vehicle",
      severity: "HIGH", status: "RESOLVED", resolvedAt: ts(FROM + 3 * H) }, { id: "a1", detectedAt: ts(FROM + H), type: "CONGESTION", rule: "robust_z", severity: "MEDIUM", status: "ACTIVE" }], nextCursor: null };
  },
  async emergencyHistory() { return [{ createdAt: ts(FROM), label: "ambulance", approach: "W", status: "RELEASED", route: [{ intersectionId: "INT-001" }, { intersectionId: "INT-002" }], confirmedBy: "op1" }]; },
};
const q = (type, nDays) => ({ type, intersectionId: "INT-001", fromMs: FROM, toMs: FROM + nDays * 86_400_000 });
const meta = { title: "Daily report - INT-001 Akbar Chowk", subtitle: "Range 2026-12-01 00:00 to 2026-12-04 00:00 PKT" };

describe("report files (HR-03)", () => {
  it("HOURLY and DAILY read hourly aggregates; totals equal their sum", async () => {
    const hourly = await buildReport(store, q("HOURLY", 3));
    expect(hourly.rows).toHaveLength(72);
    expect(hourly.rows[0]).toMatchObject({ label: "2026-12-01 00:00", vehicles: 10, meanDensity: 0.25 });
    const daily = await buildReport(store, q("DAILY", 3));
    expect(daily.rows.map((r) => r.label)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(daily.rows.map((r) => r.hours)).toEqual([24, 24, 24]);
    expect(daily.summary.vehicles).toBe(hours.reduce((s, h) => s + h.vehicles, 0));
    expect(daily.summary.classes.bus).toBe(144);
  });

  it("WEEKLY groups Monday weeks and MONTHLY calendar months from daily aggregates", async () => {
    const weekly = await buildReport(store, q("WEEKLY", 40));
    expect(weekly.rows[0]).toMatchObject({ label: "2026-11-30", days: 6 });          // Tue 1 Dec belongs to the week of Mon 30 Nov
    expect(weekly.rows[1]).toMatchObject({ label: "2026-12-07", days: 7 });
    const monthly = await buildReport(store, q("MONTHLY", 40));
    expect(monthly.rows.map((r) => [r.label, r.days])).toEqual([["2026-12", 31], ["2027-01", 9]]);
    expect(monthly.summary.vehicles).toBe(days.reduce((s, d) => s + d.vehicles, 0));
    expect(monthly.rows[0].emergencies).toBe(days.slice(0, 31).filter((d) => d.emergencies).length);
  });

  it("ANOMALY and EMERGENCY list events oldest first", async () => {
    const a = await buildReport(store, q("ANOMALY", 3));
    expect(a.rows.map((r) => r.label)).toEqual(["2026-12-01 01:00", "2026-12-01 02:00"]);
    expect(a.rows[1]).toMatchObject({ type: "BREAKDOWN", resolvedAt: "2026-12-01 03:00" });
    const e = await buildReport(store, q("EMERGENCY", 3));
    expect(e.rows[0]).toMatchObject({ vehicle: "ambulance", route: "INT-001 > INT-002", confirmedBy: "op1" });
  });

  it("CSV has title, header, rows and a total line", async () => {
    const csv = reportCsv(await buildReport(store, q("DAILY", 3)), meta).trim().split("\n");
    expect(csv[0]).toBe("# Daily report - INT-001 Akbar Chowk");
    expect(csv[2]).toBe("# Data source: camera worker measurements");
    expect(csv[3]).toBe("Date,Vehicles,Hours with data,Max queue,car,motorcycle,bus,truck,autoRickshaw");
    expect(csv).toHaveLength(4 + 3 + 1);
    expect(csv.at(-1).split(",")[1]).toBe(String(hours.reduce((s, h) => s + h.vehicles, 0)));
  });

  it("exports identify simulated data (KAN-187): note with the demo share, source column in hourly files", async () => {
    const demoStore = { ...store, hourlyAggregates: async (...a) => (await store.hourlyAggregates(...a)).map((h, k) => ({ ...h, source: k % 2 ? "demo-live" : "worker" })) };
    const r = await buildReport(demoStore, q("HOURLY", 1));
    expect(r.dataSource).toMatch(/^Data source: includes simulated demo data .*\(\d+ of \d+ rows\)$/);
    const csv = reportCsv(r, meta).split("\n");
    expect(csv[2]).toMatch(/^# Data source: includes simulated demo data/);
    expect(csv[3].endsWith(",Source")).toBe(true);
  });

  it("PDF is a valid document with the title and spans pages for long tables", async () => {
    const pdf = await reportPdf(await buildReport(store, q("HOURLY", 3)), meta);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getTitle()).toBe(meta.title);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const short = await PDFDocument.load(await reportPdf(await buildReport(store, q("EMERGENCY", 3)), { ...meta, title: "Akbar Chowk - اکبر" }));
    expect(short.getPageCount()).toBe(1);                                              // non-Latin names do not break the PDF
  });
});
