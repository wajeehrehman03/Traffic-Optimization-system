// /api/anomalies - alert history and CSV export (AD-03, all roles) and alert centre actions (AD-02, PID5).
// History: newest first, optional intersection and type, date range of at most 31 days, cursor pages.
// Actions: ACTIVE -> ACKNOWLEDGED -> RESOLVED (or ACTIVE -> RESOLVED); who and when are stored, and an audit entry is written.
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { ANOMALY_TYPES } from "./ingest.js";

const TRANSITIONS = { acknowledge: { from: ["ACTIVE"], to: "ACKNOWLEDGED" }, resolve: { from: ["ACTIVE", "ACKNOWLEDGED"], to: "RESOLVED" } };
// Every type the ingest accepts can be searched, including the Demo Mode scenario types (KAN-203).
const TYPES = ANOMALY_TYPES;
const INTERSECTION = /^INT-\d{3}$/;
const CURSOR = /^[A-Za-z0-9_-]{1,200}$/;
export const MAX_RANGE_DAYS = 31;
export const CSV_MAX_ROWS = 5000;
const PAGE = 50;

export function parseHistory({ intersectionId, type, from, to, limit, cursor }) {
  if (intersectionId && !INTERSECTION.test(intersectionId)) return { error: "invalid_intersection" };
  if (type && !TYPES.includes(type)) return { error: "invalid_type" };
  if (cursor && !CURSOR.test(cursor)) return { error: "invalid_cursor" };
  const f = Date.parse(from);
  const t = Date.parse(to);
  if (Number.isNaN(f) || Number.isNaN(t) || f >= t) return { error: "invalid_range" };
  if ((t - f) / 86_400_000 > MAX_RANGE_DAYS) return { error: "range_too_long" };
  const n = limit === undefined ? PAGE : Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > 100) return { error: "invalid_limit" };
  return { intersectionId: intersectionId || null, type: type || null, fromMs: f, toMs: t, limit: n, afterId: cursor || null };
}

const iso = (ts) => (ts?.toDate ? ts.toDate().toISOString() : null);

export function toHistoryRow(a) {
  return { id: a.id, detectedAt: iso(a.detectedAt), intersectionId: a.intersectionId, intersectionName: a.intersectionName ?? null,
    laneId: a.laneId ?? null, cameraId: a.cameraId ?? null, type: a.type, rule: a.rule, severity: a.severity, status: a.status,
    acknowledgedBy: a.acknowledgedBy ?? null, acknowledgedAt: iso(a.acknowledgedAt), resolvedBy: a.resolvedBy ?? null,
    resolvedAt: iso(a.resolvedAt), note: a.note ?? null };
}

const CSV_COLUMNS = ["id", "detectedAt", "intersectionId", "intersectionName", "laneId", "cameraId", "type", "rule", "severity",
  "status", "acknowledgedBy", "acknowledgedAt", "resolvedBy", "resolvedAt", "note"];
const cell = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function historyCsv(rows) {
  return [CSV_COLUMNS.join(","), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
}

export function anomaliesRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth));
  const staff = requireRole("ADMIN", "OPERATOR");
  const anyRole = requireRole("ADMIN", "OPERATOR", "REPORTER");

  r.get("/", anyRole, async (req, res) => {
    const q = parseHistory(req.query);
    if (q.error) return res.status(400).json({ error: q.error });
    const page = await store.anomalyHistory(q);
    return res.json({ rows: page.rows.map(toHistoryRow), nextCursor: page.nextCursor });
  });

  r.get("/export.csv", anyRole, async (req, res) => {
    const q = parseHistory({ ...req.query, limit: "100", cursor: undefined });
    if (q.error) return res.status(400).json({ error: q.error });
    const rows = [];
    let afterId = null;
    do {
      const page = await store.anomalyHistory({ ...q, afterId });
      rows.push(...page.rows.map(toHistoryRow));
      afterId = page.nextCursor;
    } while (afterId && rows.length < CSV_MAX_ROWS);
    const truncated = rows.length > CSV_MAX_ROWS || (rows.length === CSV_MAX_ROWS && afterId !== null);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="anomalies_${q.intersectionId || "all"}.csv"`);
    res.set("X-Rows", String(Math.min(rows.length, CSV_MAX_ROWS)));
    if (truncated) res.set("X-Truncated", "true");
    return res.send(historyCsv(rows.slice(0, CSV_MAX_ROWS)));
  });

  r.post("/:id/:action", staff, async (req, res) => {
    const t = TRANSITIONS[req.params.action];
    if (!t) return res.status(404).json({ error: "not_found" });
    const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 200) : null;
    const result = await store.transitionAnomaly(req.params.id, t.from, t.to, req.user.uid, note);
    if (result === null) return res.status(404).json({ error: "not_found" });
    if (result === false) return res.status(409).json({ error: "invalid_transition" });
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: `ANOMALY_${t.to}`,
      target: `anomalyAlerts/${req.params.id}`, details: note ? { note } : {} });
    return res.json({ id: req.params.id, status: t.to });
  });

  return r;
}
