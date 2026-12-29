import express from "express";
import helmet from "helmet";
import cors from "cors";

// Builds the Express application. Kept free of side effects so tests and the Vercel entry can import it.
export function createApp({ corsOrigins = process.env.CORS_ORIGINS } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  const allowed = (corsOrigins || "").split(",").map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: allowed.length ? allowed : false }));
  app.use(express.json({ limit: "100kb" }));

  // Public liveness check - the only unauthenticated endpoint (NFR-04).
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "tos-api" });
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  return app;
}
