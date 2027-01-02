// API smoke test (KAN-89, also part of TID28): runs against a deployed API with the three test accounts.
// Credentials are read from local files outside the repository and never printed.
//
//   node scripts/smoke-api.mjs [--api https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api] [--origin https://main.d2l5uhpki316tz.amplifyapp.com]
//   AWS: add --user-pool <id> --cognito-client <app client id> --accounts test-accounts-aws.txt
// Files: ~/tos-secrets/test-accounts.txt (role, email, password per line), ~/tos-secrets/firebase-web.json (apiKey).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const API = arg("--api", "https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api");
const ORIGIN = arg("--origin", "https://main.d2l5uhpki316tz.amplifyapp.com");
const SECRETS = join(homedir(), "tos-secrets");
// AWS (default): Cognito user pool + app client of the main branch (public ids, also in the dashboard bundle).
// --firebase signs in through Firebase instead (old Vercel deployment).
const COGNITO_CLIENT = process.argv.includes("--firebase") ? null : arg("--cognito-client", "pc2c6pil7spck37uloriagl1k");
const USER_POOL = arg("--user-pool", "ap-southeast-2_j9VDiJ6uT");

export function parseAccounts(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^(ADMIN|OPERATOR|REPORTER)\s+(\S+@\S+)\s+(\S+)\s*$/.exec(line.trim());
    if (m) out[m[1]] = { email: m[2], password: m[3] };
  }
  return out;
}

async function signIn(apiKey, { email, password }) {
  if (COGNITO_CLIENT) {
    // Same SRP sign-in as the dashboard (Amplify Auth); the pool does not allow plain password auth.
    const { Amplify } = await import("aws-amplify");
    const { fetchAuthSession, signIn: amplifySignIn, signOut } = await import("aws-amplify/auth");
    Amplify.configure({ Auth: { Cognito: { userPoolId: USER_POOL, userPoolClientId: COGNITO_CLIENT } } });
    await signOut().catch(() => {});
    const r = await amplifySignIn({ username: email, password });
    if (r.nextStep?.signInStep !== "DONE") throw new Error(`sign-in failed for ${email}: ${r.nextStep?.signInStep}`);
    const token = (await fetchAuthSession()).tokens.idToken.toString();
    await signOut();
    return token;
  }
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  const body = await res.json();
  if (!res.ok) throw new Error(`sign-in failed for ${email}: ${body.error?.message}`);
  return body.idToken;
}

const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail || "" });
  } catch (err) {
    results.push({ name, ok: false, detail: err.message });
  }
}
const expectStatus = async (res, status) => {
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status} ${(await res.text()).slice(0, 100)}`);
  return `${res.status}`;
};
const call = (path, { token, method = "GET", body, headers = {} } = {}) => fetch(`${API}${path}`, { method,
  headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined });

async function main() {
  const accounts = parseAccounts(readFileSync(join(SECRETS, arg("--accounts", COGNITO_CLIENT ? "test-accounts-aws.txt" : "test-accounts.txt")), "utf-8"));
  const { apiKey } = COGNITO_CLIENT ? {} : JSON.parse(readFileSync(join(SECRETS, "firebase-web.json"), "utf-8"));
  const tok = {};
  for (const role of ["ADMIN", "OPERATOR", "REPORTER"]) tok[role] = await signIn(apiKey, accounts[role]);
  const now = Date.now();
  const range = `from=${new Date(now - 7 * 86_400_000).toISOString()}&to=${new Date(now).toISOString()}`;
  const tampered = tok.REPORTER.slice(0, -6) + (tok.REPORTER.endsWith("AAAAAA") ? "BBBBBB" : "AAAAAA");

  await check("health is public", async () => expectStatus(await call("/health"), 200));
  const protectedRoutes = [["GET", "/auth/me"], ["GET", "/admin/users"], ["GET", `/reports/hourly?intersectionId=INT-001&${range}`],
    ["GET", `/reports/heatmap?intersectionId=INT-001&${range}`], ["GET", `/anomalies?${range}`], ["PATCH", "/admin/settings"],
    ["POST", "/signals/INT-001/override"], ["POST", "/emergency/x/route"], ["POST", "/cameras/CAM-001-N/preview"],
    ["PATCH", "/admin/intersections/INT-001/green-limits"], ["GET", `/reports/export?type=DAILY&format=csv&intersectionId=INT-001&${range}`]];
  for (const [method, path] of protectedRoutes) {
    await check(`${method} ${path.split("?")[0]} without token -> 401`, async () => expectStatus(await call(path, { method, body: method === "GET" ? undefined : {} }), 401));
  }
  await check("tampered ID token -> 401", async () => expectStatus(await call("/auth/me", { token: tampered }), 401));
  await check("worker ingest without token -> 401", async () => expectStatus(await call("/traffic/ingest", { method: "POST", body: { workerId: "x", seq: 1 } }), 401));
  // Vercel: 401 without the secret. AWS: the job runs on an EventBridge schedule, the HTTP route is not configured (503).
  await check("cron without secret is refused", async () => {
    const res = await call("/cron/daily-aggregates");
    if (![401, 503].includes(res.status)) throw new Error(`expected 401 or 503, got ${res.status}`);
    return `${res.status}`;
  });
  await check("unknown route -> 404 JSON", async () => expectStatus(await call("/does-not-exist", { token: tok.ADMIN }), 404));

  for (const role of ["ADMIN", "OPERATOR", "REPORTER"]) {
    await check(`${role} /auth/me returns its role`, async () => {
      const res = await call("/auth/me", { token: tok[role] });
      const body = await res.json();
      if (res.status !== 200 || body.role !== role) throw new Error(`status ${res.status}, role ${body.role}`);
      return role;
    });
  }
  await check("REPORTER -> admin users 403", async () => expectStatus(await call("/admin/users", { token: tok.REPORTER }), 403));
  await check("OPERATOR -> admin users 403", async () => expectStatus(await call("/admin/users", { token: tok.OPERATOR }), 403));
  await check("REPORTER cannot acknowledge alerts (403)", async () => expectStatus(await call("/anomalies/x/acknowledge", { token: tok.REPORTER, method: "POST", body: {} }), 403));
  await check("REPORTER cannot override signals (403)", async () => expectStatus(await call("/signals/INT-001/override", { token: tok.REPORTER, method: "POST", body: {} }), 403));
  await check("OPERATOR cannot export reports (403)", async () => expectStatus(await call(`/reports/export?type=DAILY&format=csv&intersectionId=INT-001&${range}`, { token: tok.OPERATOR }), 403));
  await check("OPERATOR cannot change settings (403)", async () => expectStatus(await call("/admin/settings", { token: tok.OPERATOR, method: "PATCH", body: {} }), 403));

  await check("ADMIN lists users", async () => {
    const res = await call("/admin/users", { token: tok.ADMIN });
    const body = await res.json();
    if (res.status !== 200 || !Array.isArray(body.users)) throw new Error(`status ${res.status}`);
    return `${body.users.length} users`;
  });
  await check("ADMIN cannot disable own account (400)", async () => {
    const me = await (await call("/auth/me", { token: tok.ADMIN })).json();
    return expectStatus(await call(`/admin/users/${me.uid}/disable`, { token: tok.ADMIN, method: "POST", body: {} }), 400);
  });
  await check("hourly report INT-001 (7 days)", async () => {
    const body = await (await call(`/reports/hourly?intersectionId=INT-001&${range}`, { token: tok.REPORTER })).json();
    return `${body.rows?.length} hours, ${body.totals?.vehicles} vehicles`;
  });
  await check("heat map INT-007 (28 days) has data", async () => {
    const r28 = `from=${new Date(now - 28 * 86_400_000).toISOString()}&to=${new Date(now).toISOString()}`;
    const body = await (await call(`/reports/heatmap?intersectionId=INT-007&${r28}`, { token: tok.REPORTER })).json();
    if (!body.hours) throw new Error("no hours");
    return `${body.hours} hours, max ${body.max}`;
  });
  await check("daily report INT-001", async () => {
    const body = await (await call(`/reports/daily?intersectionId=INT-001&${range}`, { token: tok.REPORTER })).json();
    return `${body.rows?.length} days`;
  });
  await check("anomaly history (31 days)", async () => {
    const r31 = `from=${new Date(now - 31 * 86_400_000).toISOString()}&to=${new Date(now).toISOString()}`;
    const body = await (await call(`/anomalies?${r31}&limit=100`, { token: tok.REPORTER })).json();
    return `${body.rows?.length} alerts`;
  });
  await check("REPORTER exports a daily CSV", async () => {
    const res = await call(`/reports/export?type=DAILY&format=csv&intersectionId=INT-001&${range}`, { token: tok.REPORTER });
    if (res.status !== 200 || !(res.headers.get("content-type") || "").includes("text/csv")) throw new Error(`status ${res.status}`);
    return `${res.headers.get("x-rows")} rows`;
  });
  await check("ADMIN exports a monthly PDF", async () => {
    const res = await call(`/reports/export?type=MONTHLY&format=pdf&intersectionId=INT-001&${range}`, { token: tok.ADMIN });
    const head = Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString();
    if (res.status !== 200 || head !== "%PDF-") throw new Error(`status ${res.status}, starts ${head}`);
    return "valid PDF";
  });
  await check("CORS allows the dashboard origin", async () => {
    const res = await call("/health", { headers: { Origin: ORIGIN } });
    if (res.headers.get("access-control-allow-origin") !== ORIGIN) throw new Error(`header ${res.headers.get("access-control-allow-origin")}`);
  });
  await check("CORS blocks an unlisted origin", async () => {
    const res = await call("/health", { headers: { Origin: "https://evil.example" } });
    if (res.headers.get("access-control-allow-origin")) throw new Error(`header ${res.headers.get("access-control-allow-origin")}`);
  });
  await check("security headers (helmet)", async () => {
    const res = await call("/health");
    const missing = ["x-content-type-options", "strict-transport-security", "x-frame-options"].filter((h) => !res.headers.get(h));
    if (missing.length) throw new Error(`missing ${missing.join(", ")}`);
  });

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `  (${r.detail})` : ""}`);
  console.log(`\n${results.length - failed.length}/${results.length} passed against ${API} on ${new Date().toISOString()}`);
  process.exit(failed.length ? 1 : 0);
}

if (process.argv[1]?.endsWith("smoke-api.mjs")) await main();
