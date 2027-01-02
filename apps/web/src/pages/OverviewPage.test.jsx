import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../auth/AuthContext.jsx";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("../api.js", () => ({ apiFetch }));
vi.mock("recharts", async () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return { ResponsiveContainer: Stub, AreaChart: Stub, BarChart: Stub, Area: () => null, Bar: Stub, Cell: () => null, CartesianGrid: () => null, Tooltip: () => null, XAxis: () => null, YAxis: () => null };
});
const { default: OverviewPage } = await import("./OverviewPage.jsx");

const overview = {
  generatedAt: Date.parse("2027-01-02T10:00:00Z"),
  kpis: { activeCameras: { value: 19, total: 20 }, activeIntersections: { value: 20, total: 20 }, vehicles24h: { value: 48210 }, vehiclesLastHour: { value: 2310 },
    avgWaitEstimateS: { value: 7 }, avgCongestionPct: { value: 52 }, activeEmergencies: { value: 1 }, openIncidents: { value: 3 }, adaptiveSharePct: { value: 96 },
    dataAvailabilityPct: { value: 100 }, resolvedAnomalies7d: { value: 41 }, modelValidation: { model: "YOLOE-11L", mAP50: 0.624, source: "TID6" } },
  volume24h: [], classDistribution: { car: 600, motorcycle: 300, autoRickshaw: 0, bus: 50, truck: 50 }, congestion: [], peakHours: [],
  emergencies7d: { total: 4, released: 3, avgCorridorS: 45, avgConfirmS: 12 }, signalSources1h: { ADAPTIVE: 24, MANUAL: 1 }, alertsByType7d: {},
  recentAlerts: [{ id: "a1", type: "ACCIDENT", severity: "HIGH", status: "ACTIVE", intersectionId: "INT-007", detectedAt: Date.parse("2027-01-02T09:58:00Z") }],
};

test("shows the network KPIs with their labels and the measured model metric (KAN-194)", async () => {
  apiFetch.mockResolvedValue(overview);
  render(<MemoryRouter><AuthContext.Provider value={{ profile: { role: "REPORTER" }, getToken: async () => "t" }}><OverviewPage /></AuthContext.Provider></MemoryRouter>);
  expect(await screen.findByText("48,210")).toBeInTheDocument();
  expect(screen.getByText("19/20")).toBeInTheDocument();
  expect(screen.getByText("0.624")).toBeInTheDocument();
  expect(screen.getByText(/YOLOE-11L, measured \(TID6\)/)).toBeInTheDocument();
  expect(screen.getByText("estimate from current queues")).toBeInTheDocument();
  expect(screen.getByText(/accident · INT-007/)).toBeInTheDocument();
  expect(screen.queryByText("Live camera previews")).toBeNull();          // previews are for staff only
  expect(apiFetch).toHaveBeenCalledWith("/overview", { token: "t" });
});
