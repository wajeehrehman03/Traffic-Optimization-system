import { useCallback, useEffect, useState } from "react";
import { Users as UsersIcon } from "lucide-react";
import { PageHeader } from "../ui/index.jsx";
import { apiFetch } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";

const ROLES = ["ADMIN", "OPERATOR", "REPORTER"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ERRORS = {
  invalid_email: "Enter a valid email address.",
  weak_password: "The password needs at least 8 characters.",
  invalid_role: "Choose a role.",
  email_exists: "A user with this email already exists.",
  cannot_modify_self: "You cannot change or disable your own account.",
};

// Client-side checks mirror the API (DM-04) so mistakes are shown before anything is sent.
export function validateNewUser({ email, password, role }) {
  if (!EMAIL.test(email.trim())) return "invalid_email";
  if (password.length < 8) return "weak_password";
  if (!ROLES.includes(role)) return "invalid_role";
  return null;
}

// PID8 - Admin user management (DM-04): list users, create one with a role, change roles, disable, revoke sessions.
export function UsersView({ users, me, onCreate, onRole, onDisable, onRevoke, error }) {
  const [form, setForm] = useState({ email: "", displayName: "", password: "", role: "OPERATOR" });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(null);
  const input = "mt-1 w-full rounded bg-raised border border-line px-2 py-1 text-ink";

  async function run(key, fn, ok) {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      return true;
    } catch (err) {
      setMsg({ ok: false, text: ERRORS[err.code] || "The change could not be saved." });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function create(e) {
    e.preventDefault();
    const invalid = validateNewUser(form);
    if (invalid) {
      setMsg({ ok: false, text: ERRORS[invalid] });
      return;
    }
    const body = { ...form, email: form.email.trim(), displayName: form.displayName.trim() || undefined };
    if (await run("create", () => onCreate(body), `Created ${body.email} as ${form.role}.`)) {
      setForm({ email: "", displayName: "", password: "", role: "OPERATOR" });
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={create} noValidate aria-label="Create user" className="bg-panel border border-line rounded-lg p-4 grid gap-3 sm:grid-cols-5 items-end">
        <h2 className="font-semibold sm:col-span-5">Create user</h2>
        <label className="text-sm">Email
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={input} />
        </label>
        <label className="text-sm">Display name
          <input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className={input} />
        </label>
        <label className="text-sm">Temporary password
          <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={input} />
        </label>
        <label className="text-sm">Role
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={input}>
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <button disabled={busy === "create"} className="rounded-lg bg-accent text-canvas hover:bg-accent-strong px-4 py-1.5 font-medium disabled:opacity-40">Create</button>
      </form>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-crit"}`}>{msg.text}</p>}
      {error && <p role="alert" className="text-sm text-crit">Could not load users ({error}).</p>}
      <section className="bg-panel border border-line rounded-lg p-4">
        <h2 className="font-semibold mb-3">Users ({users.length})</h2>
        <table className="w-full text-sm" aria-label="Users">
          <thead className="text-left text-xs text-ink-faint">
            <tr><th className="py-1">Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const self = u.uid === me;
              return (
                <tr key={u.uid} className="border-t border-line">
                  <td className="py-1.5">{u.displayName || "-"}{self && <span className="text-xs text-ink-faint"> (you)</span>}</td>
                  <td>{u.email}</td>
                  <td>
                    <select aria-label={`Role of ${u.email}`} value={u.role} disabled={self || !!busy || u.active === false}
                      onChange={(e) => run(`role:${u.uid}`, () => onRole(u.uid, e.target.value), `${u.email} is now ${e.target.value}; they must sign in again.`)}
                      className="rounded bg-raised border border-line px-1 py-0.5 text-ink disabled:opacity-50">
                      {ROLES.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </td>
                  <td>{u.active === false ? <span className="text-crit">Disabled</span> : "Active"}</td>
                  <td className="text-right space-x-2 whitespace-nowrap">
                    <button disabled={!!busy || u.active === false} onClick={() => run(`revoke:${u.uid}`, () => onRevoke(u.uid), `Signed ${u.email} out of all sessions.`)}
                      className="rounded border border-line px-2 py-0.5 text-xs disabled:opacity-40">Sign out everywhere</button>
                    <button disabled={self || !!busy || u.active === false} onClick={() => run(`disable:${u.uid}`, () => onDisable(u.uid), `Disabled ${u.email}.`)}
                      className="rounded border border-crit/40 px-2 py-0.5 text-xs text-crit disabled:opacity-40">Disable</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export default function UsersPage() {
  const { getToken, user } = useAuth();
  const [state, setState] = useState({ users: [], error: null });
  const load = useCallback(async () => {
    try {
      const { users } = await apiFetch("/admin/users", { token: await getToken() });
      setState({ users: [...users].sort((a, b) => (a.email || "").localeCompare(b.email || "")), error: null });
    } catch (err) {
      setState((s) => ({ ...s, error: err.code || "failed" }));
    }
  }, [getToken]);
  useEffect(() => { load(); }, [load]);

  const call = (path, method, body) => async () => {
    await apiFetch(path, { method, token: await getToken(), body });
    await load();
  };
  return (
    <div className="space-y-5">
      <PageHeader icon={UsersIcon} title="Users" subtitle="Create accounts, assign roles, disable access and sign users out (DM-04)" />
      <UsersView {...state} me={user?.uid}
    onCreate={(body) => call("/admin/users", "POST", body)()}
    onRole={(uid, role) => call(`/admin/users/${uid}/role`, "PATCH", { role })()}
    onDisable={(uid) => call(`/admin/users/${uid}/disable`, "POST", {})()}
    onRevoke={(uid) => call(`/admin/users/${uid}/revoke`, "POST", {})()} />
    </div>
  );
}
