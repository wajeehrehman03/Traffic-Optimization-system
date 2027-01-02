import express from "express";
import helmet from "helmet";
import cors from "cors";
import { authRouter, adminUsersRouter } from "./routes/users.js";
import { adminCamerasRouter, camerasRouter } from "./routes/cameras.js";
import { ingestRouter } from "./routes/ingest.js";
import { adminIntersectionsRouter } from "./routes/intersections.js";
import { signalsRouter } from "./routes/signals.js";
import { adminSettingsRouter } from "./routes/settings.js";
import { reportsRouter } from "./routes/reports.js";
import { emergencyRouter } from "./routes/emergency.js";
import { anomaliesRouter } from "./routes/anomalies.js";
import { cronRouter } from "./routes/cron.js";
import { simulationRouter } from "./routes/simulation.js";
import { overviewRouter } from "./routes/overview.js";

// Builds the Express application. Dependencies (Firebase Auth, Firestore store) are injected so tests can use
// fakes; when omitted they are created lazily from the Firebase Admin SDK.
export function createApp({ corsOrigins = process.env.CORS_ORIGINS, deps } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  const allowed = (corsOrigins || "").split(",").map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: allowed.length ? allowed : false }));
  app.use(express.json({ limit: "512kb" })); // fits one preview frame (<= 300,000 base64 chars)

  // Public liveness check - the only unauthenticated endpoint (NFR-04).
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "tos-api" });
  });

  const lazy = deps || lazyDeps();
  app.use("/api/auth", authRouter(lazy));
  app.use("/api/admin/users", adminUsersRouter(lazy));
  app.use("/api/admin/cameras", adminCamerasRouter(lazy));
  app.use("/api/cameras", camerasRouter(lazy));
  app.use("/api/admin/intersections", adminIntersectionsRouter(lazy));
  app.use("/api/signals", signalsRouter(lazy));
  app.use("/api/admin/settings", adminSettingsRouter(lazy));
  app.use("/api/reports", reportsRouter(lazy));
  app.use("/api/emergency", emergencyRouter(lazy));
  app.use("/api/anomalies", anomaliesRouter(lazy));
  app.use("/api/simulation", simulationRouter(lazy));
  app.use("/api/overview", overviewRouter(lazy));
  app.use("/api/cron", cronRouter({ ...lazy, cronSecret: deps?.cronSecret ?? process.env.CRON_SECRET }));
  app.use("/api/traffic", ingestRouter({ ...lazy, workerToken: deps?.workerToken ?? process.env.WORKER_TOKEN }));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  // Never leak stack traces to clients.
  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: "internal_error" });
  });

  return app;
}

// Defers loading the Admin SDK until a request actually needs it.
function lazyDeps() {
  let real;
  const load = async () => {
    if (!real) {
      const [{ adminAuth, adminDb }, { firestoreStore }, { firestoreTrafficStore }] = await Promise.all([
        import("./firebase.js"), import("./store.js"), import("./trafficStore.js")]);
      real = { auth: adminAuth(), store: firestoreStore(adminDb()), traffic: firestoreTrafficStore(adminDb()) };
    }
    return real;
  };
  const proxy = (key) => new Proxy({}, {
    get: (_t, prop) => async (...args) => (await load())[key][prop](...args),
  });
  return { auth: proxy("auth"), store: proxy("store"), traffic: proxy("traffic") };
}
