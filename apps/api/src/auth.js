// Firebase ID-token verification and role checks (Version 6.1, Section 6.2.3).
// Admin SDK calls bypass Firestore Security Rules, so every route enforces roles here.
import { ROLES } from "@tos/shared";

function bearer(req) {
  const h = req.get("authorization") || "";
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1] : null;
}

export function requireAuth(auth, { checkRevoked = false } = {}) {
  return async (req, res, next) => {
    const token = bearer(req);
    if (!token) return res.status(401).json({ error: "missing_token" });
    try {
      const decoded = await auth.verifyIdToken(token, checkRevoked);
      const role = ROLES.includes(decoded.role) ? decoded.role : null;
      req.user = { uid: decoded.uid, email: decoded.email || null, role };
      return next();
    } catch (err) {
      const code = err?.code || "";
      if (code === "auth/user-disabled") return res.status(403).json({ error: "account_disabled" });
      if (code === "auth/id-token-revoked") return res.status(401).json({ error: "session_revoked" });
      if (code === "auth/id-token-expired") return res.status(401).json({ error: "token_expired" });
      return res.status(401).json({ error: "invalid_token" });
    }
  };
}

export function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user?.role || !allowed.includes(req.user.role)) {
      return res.status(403).json({ error: "forbidden" });
    }
    return next();
  };
}
