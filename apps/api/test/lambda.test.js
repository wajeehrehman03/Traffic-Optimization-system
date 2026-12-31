import { describe, expect, it } from "vitest";
import { dailyAggregatesHandler, handler } from "../src/lambda.js";

// Lambda Function URL event (payload format 2.0).
const urlEvent = (path, headers = {}) => ({
  version: "2.0", routeKey: "$default", rawPath: path, rawQueryString: "", headers: { host: "abc.lambda-url.ap-south-1.on.aws", ...headers },
  requestContext: { http: { method: "GET", path, protocol: "HTTP/1.1", sourceIp: "203.0.113.1", userAgent: "vitest" }, domainName: "abc.lambda-url.ap-south-1.on.aws" },
  isBase64Encoded: false,
});

describe("AWS Lambda adapter (KAN-166)", () => {
  it("serves the Express app through a Function URL event", async () => {
    const res = await handler(urlEvent("/api/health"), {});
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: "ok", service: "tos-api" });
  });

  it("protected routes still require a token", async () => {
    const res = await handler(urlEvent("/api/auth/me"), {});
    expect(res.statusCode).toBe(401);
  });

  it("the scheduled handler builds daily aggregates with the shared job", async () => {
    const built = [];
    const store = {
      async listIntersectionIds() { return ["INT-001"]; },
      async dailyExists() { return new Set(); },
      async hourlyAggregates() { return []; },
      async countEvents() { return { anomalies: 0, emergencies: 0 }; },
      async setDaily(d) { built.push(d.dateKey); },
    };
    const out = await dailyAggregatesHandler({ date: "2026-12-30" }, {}, { store, nowMs: Date.parse("2026-12-31T05:00:00Z") });
    expect(out.built).toEqual(["INT-001_20261230"]);
    expect(built).toEqual(["20261230"]);
    await expect(dailyAggregatesHandler({ date: "2999-01-01" }, {}, { store })).rejects.toThrow("invalid_date");
  });
});
