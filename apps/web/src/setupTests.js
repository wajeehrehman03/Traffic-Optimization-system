import "@testing-library/jest-dom/vitest";

// Amplify Data is not available in unit tests: components get an inert data layer (tests that need live data
// mock "./data.js" themselves).
vi.mock("./data.js", () => ({
  API_BASE: "http://localhost:5000/api",
  outputs: null,
  watch: () => () => {},
  watchOne: () => () => {},
  watchLatest: () => () => {},
  getOne: async () => null,
  byId: (a, b) => a.id.localeCompare(b.id),
  newest: (f) => (a, b) => (b[f]?.toMillis?.() ?? 0) - (a[f]?.toMillis?.() ?? 0),
}));
