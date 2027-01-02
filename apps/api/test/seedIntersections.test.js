import { describe, expect, it } from "vitest";
import { DEMO_VIDEOS, INTERSECTIONS } from "../scripts/seed-intersections.js";

describe("demo city seed (KAN-163)", () => {
  it("has 20 intersections in four areas with unique ids and Lahore coordinates", () => {
    expect(INTERSECTIONS).toHaveLength(20);
    expect(new Set(INTERSECTIONS.map((i) => i.id)).size).toBe(20);
    expect([...new Set(INTERSECTIONS.map((i) => i.area))].sort()).toEqual(["DHA", "Gulberg", "Johar Town", "Model Town"]);
    expect(INTERSECTIONS.every((i) => i.lat > 31.4 && i.lat < 31.6 && i.lng > 74.2 && i.lng < 74.5)).toBe(true);
    expect(INTERSECTIONS.slice(0, 6).map((i) => i.id)).toEqual(["INT-001", "INT-002", "INT-003", "INT-004", "INT-005", "INT-006"]);
  });
  it("demo videos are stored Pexels / Pixabay clips (served from the site, not hotlinked)", () => {
    expect(DEMO_VIDEOS.length).toBeGreaterThanOrEqual(6);
    expect(DEMO_VIDEOS.every((u) => /^demo\/videos\/(pexels|pixabay)-\d+-[a-z-]+-360\.mp4$/.test(u))).toBe(true);
  });
});
