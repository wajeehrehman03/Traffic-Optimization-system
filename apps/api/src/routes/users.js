// /api/auth/* and /api/admin/users/* (DM-04, EV-03 admin screens).
import { Router } from "express";
import { ROLES } from "@tos/shared";
import { requireAuth, requireRole } from "../auth.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function authRouter({ auth, store }) {
  const r = Router();
  // Returns the caller's verified identity and profile; refuses deactivated profiles.
  r.get("/me", requireAuth(auth), async (req, res) => {
    const profile = await store.getUser(req.user.uid);
    if (!profile || profile.active === false) return res.status(403).json({ error: "account_disabled" });
    if (!req.user.role) return res.status(403).json({ error: "no_role" });
    return res.json({ uid: req.user.uid, email: req.user.email, role: req.user.role,
      displayName: profile.displayName || null });
  });
  return r;
}

export function adminUsersRouter({ auth, store }) {
  const r = Router();
  r.use(requireAuth(auth, { checkRevoked: true }), requireRole("ADMIN"));

  const audit = (req, action, target, details = {}) =>
    store.addAudit({ actorUid: req.user.uid, actorRole: req.user.role, action, target, details });

  r.get("/", async (_req, res) => {
    res.json({ users: await store.listUsers(50) });
  });

  r.post("/", async (req, res) => {
    const { email, password, displayName, role } = req.body || {};
    if (!EMAIL.test(email || "")) return res.status(400).json({ error: "invalid_email" });
    if (typeof password !== "string" || password.length < 8) return res.status(400).json({ error: "weak_password" });
    if (!ROLES.includes(role)) return res.status(400).json({ error: "invalid_role" });
    let user;
    try {
      user = await auth.createUser({ email, password, displayName: displayName || email });
    } catch (err) {
      if (err.code === "auth/email-already-exists") return res.status(409).json({ error: "email_exists" });
      throw err;
    }
    await auth.setCustomUserClaims(user.uid, { role });
    await store.setUser(user.uid, { email, displayName: displayName || email, role, active: true, revokeTime: null });
    await audit(req, "USER_CREATED", `users/${user.uid}`, { role });
    return res.status(201).json({ uid: user.uid, role });
  });

  // An administrator cannot demote or disable their own account (avoids locking everyone out).
  const notSelf = (req, res, next) => (req.params.uid === req.user.uid ? res.status(400).json({ error: "cannot_modify_self" }) : next());

  r.patch("/:uid/role", notSelf, async (req, res) => {
    const { role } = req.body || {};
    if (!ROLES.includes(role)) return res.status(400).json({ error: "invalid_role" });
    await auth.setCustomUserClaims(req.params.uid, { role });
    await auth.revokeRefreshTokens(req.params.uid); // user signs in again with the new claim
    await store.updateUser(req.params.uid, { role, revokeTime: store.now() });
    await audit(req, "ROLE_CHANGED", `users/${req.params.uid}`, { role });
    return res.json({ uid: req.params.uid, role });
  });

  r.post("/:uid/disable", notSelf, async (req, res) => {
    await auth.updateUser(req.params.uid, { disabled: true });
    await auth.revokeRefreshTokens(req.params.uid);
    await store.updateUser(req.params.uid, { active: false, revokeTime: store.now() });
    await audit(req, "USER_DISABLED", `users/${req.params.uid}`);
    return res.json({ uid: req.params.uid, active: false });
  });

  r.post("/:uid/revoke", async (req, res) => {
    await auth.revokeRefreshTokens(req.params.uid);
    await store.updateUser(req.params.uid, { revokeTime: store.now() });
    await audit(req, "SESSION_REVOKED", `users/${req.params.uid}`);
    return res.json({ uid: req.params.uid, revoked: true });
  });

  return r;
}
