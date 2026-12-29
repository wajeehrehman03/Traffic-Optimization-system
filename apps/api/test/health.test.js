import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

describe("health endpoint", () => {
  it("returns ok without authentication", async () => {
    const res = await request(createApp()).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", service: "tos-api" });
  });

  it("returns 404 JSON for unknown API routes", async () => {
    const res = await request(createApp()).get("/api/unknown");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("not_found");
  });

  it("sets security headers and hides the framework", async () => {
    const res = await request(createApp()).get("/api/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });
});
