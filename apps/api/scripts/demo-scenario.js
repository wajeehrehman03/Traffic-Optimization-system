// Demo scenario (KAN-165): injects clearly labelled events through the real ingest API (workerId "demo-scenario"),
// so the alert and emergency workflows can be shown even though the small pretrained detector rarely recognises
// emergency vehicles. Everything after the injection is the real system: alert centre, route confirmation and -
// with the laptop worker started with -Corridor - the SUMO green corridor reporting ACTIVE / RELEASED.
//
//   node scripts/demo-scenario.js anomalies     three traffic alerts in different areas
//   node scripts/demo-scenario.js emergency     ambulance approaching Akbar Chowk (INT-001) from the west
//   node scripts/demo-scenario.js all
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function anomalies(nowMs, run) {
  const at = new Date(nowMs).toISOString();
  return [
    { key: `${run}-cong`, intersectionId: "INT-007", laneId: "N1", cameraId: "CAM-007-N", type: "CONGESTION", rule: "robust_z",
      severity: "MEDIUM", detectedAt: at, details: { z: 5.2, density: 0.91, baselineMedian: 0.42, demo: true } },
    { key: `${run}-brk`, intersectionId: "INT-014", laneId: "E1", cameraId: "CAM-014-N", type: "BREAKDOWN", rule: "stationary_vehicle",
      severity: "HIGH", detectedAt: at, details: { stationaryS: 48, toStopLine: 62.5, demo: true } },
    { key: `${run}-dq`, intersectionId: "INT-018", cameraId: "CAM-018-N", type: "DATA_QUALITY", rule: "no_frames",
      severity: "MEDIUM", detectedAt: at, details: { windowsWithoutFrames: 2, demo: true } },
  ];
}

export function emergency(nowMs, run) {
  return [{ key: `${run}-amb`, cameraId: "CAM-001-N", intersectionId: "INT-001", approach: "W", laneId: "W1", label: "ambulance",
    confidence: 0.82, detectedAt: new Date(nowMs).toISOString() }];
}

export function envelope(step, nowMs, run, seq = 1) {
  const body = { workerId: "demo-scenario", bootId: run, seq };
  if (step === "anomalies" || step === "all") body.anomalies = anomalies(nowMs, run);
  if (step === "emergency" || step === "all") body.emergencies = emergency(nowMs, run);
  return body;
}

async function main() {
  const step = process.argv[2];
  if (!["anomalies", "emergency", "all"].includes(step)) {
    console.error("usage: node scripts/demo-scenario.js anomalies|emergency|all");
    process.exit(1);
  }
  const api = process.env.API_BASE_URL || "https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api";
  const token = (process.env.WORKER_TOKEN || readFileSync(join(homedir(), "tos-secrets", "worker_token.txt"), "utf-8")).trim();
  const run = `scn-${Date.now().toString(36)}`;
  const res = await fetch(`${api}/traffic/ingest`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(envelope(step, Date.now(), run)) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`HTTP ${res.status}`, out);
    process.exit(1);
  }
  console.log(`demo-scenario ${step}: ${out.anomaliesWritten} anomaly alerts, ${out.emergenciesCreated} emergency events created (labelled demo-scenario)`);
  if (out.emergenciesCreated) console.log("Next: sign in as OPERATOR, open Alerts, choose the route INT-001 > INT-002 > INT-003 > INT-004 and confirm.");
}

if (process.argv[1]?.endsWith("demo-scenario.js")) await main();
