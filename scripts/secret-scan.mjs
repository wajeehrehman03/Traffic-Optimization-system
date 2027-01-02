// Secret scan (TID28 step 6, KAN-86): searches the whole git history and the built dashboard bundle for
// credentials. Two kinds of checks:
//   1. patterns that must never appear (private keys, service-account JSON, RTSP URLs with a password),
//   2. the real secret values (worker token, cron secret, service-account key, test passwords) read from the local
//      secret folder - compared in memory, never printed.
//
//   node scripts/secret-scan.mjs [--bundle apps/web/dist]
// The Firebase web API key is public by design (it identifies the project; access is enforced by Auth and Rules).
import { execSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const PATTERNS = [
  ["private key block", /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["service-account JSON", /"type"\s*:\s*"service_account"/],
  ["service-account private_key field", /"private_key"\s*:\s*"-----BEGIN/],
  ["RTSP URL with password", /rtsp:\/\/[^\s:@/"']+:[^\s@/"']+@/i],
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["GitHub token", /gh[pousr]_[A-Za-z0-9]{36}/],
];

// Values longer than 12 characters from the local secret files (and the private key of the service account).
export function secretValues(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (!statSync(p).isFile() || f.endsWith(".pub") || f === "firebase-web.json") continue;
    const text = readFileSync(p, "utf-8");
    if (f.endsWith(".json")) {
      try {
        const j = JSON.parse(text);
        if (j.private_key) out.push(j.private_key.split("\n").find((l) => l.length > 40) || j.private_key);
        if (j.private_key_id) out.push(j.private_key_id);
      } catch { /* not JSON */ }
    } else if (f === "test-accounts.txt") {
      for (const line of text.split(/\r?\n/)) {
        const m = /^(ADMIN|OPERATOR|REPORTER)\s+\S+\s+(\S+)$/.exec(line.trim());
        if (m) out.push(m[2]);
      }
    } else if (!/BEGIN .*PRIVATE KEY/.test(text)) {
      out.push(text.trim());
    } else {
      out.push(text.split(/\r?\n/).find((l) => l.length > 40));
    }
  }
  return out.filter((v) => v && v.length >= 12);
}

// Test files deliberately contain fake credentials (e.g. rtsp://user:pass@10.0.5.21 in TID3, which checks that the
// password is stripped); the pattern checks skip them, the real-secret check still covers every file.
// The scanner itself documents an example fake credential in a comment, so it is treated like a test file.
export const TEST_FILE = /(\.test\.|\.it\.js|(^|\/)tests?\/|^scripts\/secret-scan\.mjs$)/;

export function scan(text, values, { patterns = true } = {}) {
  const hits = patterns ? PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name) : [];
  values.forEach((v, i) => { if (text.includes(v)) hits.push(`local secret #${i + 1}`); });
  return hits;
}

function filesUnder(dir) {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? filesUnder(join(dir, f)) : [join(dir, f)]));
}

function main() {
  const bundleDir = process.argv.includes("--bundle") ? process.argv[process.argv.indexOf("--bundle") + 1] : "apps/web/dist";
  const values = secretValues(process.env.TOS_SECRETS || join(homedir(), "tos-secrets"));
  const history = execSync("git log --all -p --no-color", { maxBuffer: 1024 * 1024 * 1024 }).toString("utf-8");
  const commits = execSync("git rev-list --all --count").toString().trim();
  // Split the history into per-file diff sections so test fixtures can be told apart.
  const sections = history.split(/^diff --git /m);
  const historyHits = [...new Set(sections.flatMap((sec) => {
    const path = /^a\/(\S+)/.exec(sec)?.[1] || "";
    return scan(sec, values, { patterns: !TEST_FILE.test(path) }).map((h) => (path ? `${h} (${path})` : h));
  }))];
  const bundleFiles = existsSync(bundleDir) ? filesUnder(bundleDir) : [];
  const bundleHits = bundleFiles.flatMap((f) => scan(readFileSync(f, "utf-8"), values).map((h) => `${h} in ${f}`));
  console.log(`git history: ${commits} commits scanned, ${PATTERNS.length} patterns + ${values.length} local secret values -> ${historyHits.length ? historyHits.join(", ") : "no findings"}`);
  console.log(`bundle ${bundleDir}: ${bundleFiles.length} files -> ${bundleHits.length ? bundleHits.join(", ") : "no findings"}`);
  process.exit(historyHits.length || bundleHits.length ? 1 : 0);
}

if (process.argv[1]?.endsWith("secret-scan.mjs")) main();
