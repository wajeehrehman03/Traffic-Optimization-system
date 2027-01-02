// Test accounts and API helpers for the browser suite. Credentials come from files outside the repository
// (~/tos-secrets) or environment variables, and are never logged.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";

const SECRETS = process.env.TOS_SECRETS || join(homedir(), "tos-secrets");
export const API = process.env.API_BASE_URL || "https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api";
// Signed-in browser state per role (Firebase IndexedDB / Amplify localStorage session), written by auth.setup.js, git-ignored.
export const authFile = (role) => join(import.meta.dirname, ".auth", `${role.toLowerCase()}.json`);

let accounts;
export function account(role) {
  if (!accounts) {
    accounts = {};
    for (const line of readFileSync(join(SECRETS, process.env.TOS_ACCOUNTS || "test-accounts-aws.txt"), "utf-8").split(/\r?\n/)) {
      const m = /^(ADMIN|OPERATOR|REPORTER)\s+(\S+@\S+)\s+(\S+)\s*$/.exec(line.trim());
      if (m) accounts[m[1]] = { email: m[2], password: m[3] };
    }
  }
  return accounts[role];
}

export async function login(page, role) {
  const { email, password } = account(role);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("link", { name: "City map" })).toBeVisible();
}

// Labelled demo events through the real ingest API (same path as the worker), so each browser run has its own.
export async function inject(body) {
  const token = (process.env.WORKER_TOKEN || readFileSync(join(SECRETS, "worker_token.txt"), "utf-8")).trim();
  const run = `e2e-${Date.now().toString(36)}`;
  const res = await fetch(`${API}/traffic/ingest`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ workerId: "demo-scenario", bootId: run, seq: 1, ...body(run) }) });
  expect(res.ok).toBeTruthy();
  return run;
}
