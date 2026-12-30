// /api/cron/daily-aggregates - Vercel Cron, once a day (vercel.json). Builds dailyAggregates for the previous local
// day for every intersection from its 24 hourlyAggregates and count() queries, and re-runs any day of the last 7
// that is missing (idempotent IDs). ?date=YYYY-MM-DD rebuilds one day. Only Vercel's CRON_SECRET is accepted.
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { DAY_MS, buildDaily, localDay, parseDay } from "../aggregates.js";

export const BACKFILL_DAYS = 7;

export function requireCronSecret(secret) {
  return (req, res, next) => {
    if (!secret) return res.status(503).json({ error: "cron_secret_not_configured" });
    const m = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") || "");
    const given = Buffer.from(m ? m[1] : "");
    const expected = Buffer.from(secret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return res.status(401).json({ error: "invalid_cron_secret" });
    return next();
  };
}

export function cronRouter({ store, cronSecret, now = () => Date.now() }) {
  const r = Router();
  r.use(requireCronSecret(cronSecret));

  r.get("/daily-aggregates", async (req, res) => {
    let days;
    if (req.query.date !== undefined) {
      const day = parseDay(req.query.date);
      if (!day || day.startMs + DAY_MS > now()) return res.status(400).json({ error: "invalid_date" });
      days = [day];
    } else {
      const today = localDay(now());
      days = Array.from({ length: BACKFILL_DAYS }, (_, i) => localDay(today.startMs - (i + 1) * DAY_MS));
    }
    const intersections = await store.listIntersectionIds();
    const yesterday = localDay(localDay(now()).startMs - DAY_MS).key;
    const ids = days.flatMap((d) => intersections.map((i) => `${i}_${d.key}`));
    const existing = req.query.date !== undefined ? new Set() : await store.dailyExists(ids);
    const built = [];
    for (const day of days) {
      for (const intersectionId of intersections) {
        const id = `${intersectionId}_${day.key}`;
        if (existing.has(id) && day.key !== yesterday) continue;        // yesterday is always rebuilt
        const hours = await store.hourlyAggregates(intersectionId, day.startMs, day.startMs + DAY_MS);
        const counts = await store.countEvents(intersectionId, day.startMs, day.startMs + DAY_MS);
        await store.setDaily(buildDaily(intersectionId, day, hours, counts));
        built.push(id);
      }
    }
    return res.json({ built, days: days.map((d) => d.key) });
  });

  return r;
}
