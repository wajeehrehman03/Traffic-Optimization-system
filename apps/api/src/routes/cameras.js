// /api/admin/cameras - camera registration (VD-01 enabler, PID7, Sequence 2).
// /api/cameras/:id/preview - on-demand annotated preview (VD-04).
import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { parseRtsp } from "../rtsp.js";

const APPROACHES = ["N", "E", "S", "W"];
const INTERSECTION_ID = /^INT-\d{3}$/;

export function adminCamerasRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }), requireRole("ADMIN"));

  r.post("/", async (req, res) => {
    const { intersectionId, approach, rtspUrl, name } = req.body || {};
    if (!INTERSECTION_ID.test(intersectionId || "")) return res.status(400).json({ error: "invalid_intersection" });
    if (!APPROACHES.includes(approach)) return res.status(400).json({ error: "invalid_approach" });
    const rtsp = parseRtsp(rtspUrl);
    if (!rtsp) return res.status(400).json({ error: "invalid_rtsp", message: "Invalid RTSP address" });
    if (!(await store.getIntersection(intersectionId))) return res.status(404).json({ error: "intersection_not_found" });

    const id = `CAM-${intersectionId.slice(4)}-${approach}`;
    if (await store.getCamera(id)) return res.status(409).json({ error: "camera_exists", id });
    const camera = {
      intersectionId, approach, name: name || id, scheme: rtsp.scheme, rtspHost: rtsp.rtspHost,
      status: "PENDING", lastHeartbeat: null, calibration: { status: "UNCALIBRATED" },
    };
    await store.createCamera(id, camera);
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: "CAMERA_REGISTERED",
      target: `cameras/${id}`, details: { intersectionId, approach } });
    return res.status(201).json({ id, ...camera, credentialsStripped: rtsp.credentialsStripped });
  });

  r.delete("/:id", async (req, res) => {
    if (!(await store.getCamera(req.params.id))) return res.status(404).json({ error: "not_found" });
    await store.deleteCamera(req.params.id);
    await store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action: "CAMERA_REMOVED",
      target: `cameras/${req.params.id}` });
    return res.status(204).end();
  });

  return r;
}

export const PREVIEW_WINDOW_MS = 60_000;

// Staff ask for the annotated preview of one camera. The request lapses after 60 s unless renewed, so the worker
// stops uploading frames when nobody is watching (Spark plan: preview writes only while viewed).
export function camerasRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth), requireRole("ADMIN", "OPERATOR"));

  r.post("/:id/preview", async (req, res) => {
    const { action = "start" } = req.body || {};
    if (!["start", "stop"].includes(action)) return res.status(400).json({ error: "invalid_action" });
    if (!(await store.getCamera(req.params.id))) return res.status(404).json({ error: "not_found" });
    const until = action === "start" ? Date.now() + PREVIEW_WINDOW_MS : null;
    await store.setPreviewRequest(req.params.id, until);
    return res.json({ id: req.params.id, previewRequestedUntil: until });
  });

  return r;
}
