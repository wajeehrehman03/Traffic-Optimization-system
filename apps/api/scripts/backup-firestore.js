// Firestore backup and restore (FB-9, KAN-143). The Spark plan has no managed backups or exports, so this script
// exports every collection to a dated JSON file outside the repository (Timestamps kept), and restores from it.
//
//   node scripts/backup-firestore.js backup  [--out <dir>]            default ~/tos-backups
//   node scripts/backup-firestore.js restore <file> [--only users,intersections] [--yes]
// Restore overwrites documents with the same IDs; without --yes it only prints what it would write.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Timestamp } from "firebase-admin/firestore";

export function encode(value) {
  if (value instanceof Timestamp) return { __ts: value.toMillis() };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
  return value;
}

export function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === "object") {
    if (Object.keys(value).length === 1 && typeof value.__ts === "number") return Timestamp.fromMillis(value.__ts);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
  }
  return value;
}

async function backup(db, outDir) {
  const out = { project: process.env.FIREBASE_PROJECT_ID || "tos-fyp", createdAt: new Date().toISOString(), collections: {} };
  for (const col of await db.listCollections()) {
    const snap = await col.get();
    out.collections[col.id] = Object.fromEntries(snap.docs.map((d) => [d.id, encode(d.data())]));
    console.log(`${col.id}: ${snap.size}`);
  }
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `tos-firestore-${out.createdAt.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(out));
  console.log(`backup written to ${file}`);
}

async function restore(db, file, only, yes) {
  const data = JSON.parse(readFileSync(file, "utf-8"));
  for (const [col, docs] of Object.entries(data.collections)) {
    if (only && !only.includes(col)) continue;
    const entries = Object.entries(docs);
    console.log(`${col}: ${entries.length} documents${yes ? "" : " (dry run)"}`);
    if (!yes) continue;
    for (let k = 0; k < entries.length; k += 400) {
      const batch = db.batch();
      for (const [id, d] of entries.slice(k, k + 400)) batch.set(db.collection(col).doc(id), decode(d));
      await batch.commit();
    }
  }
}

async function main() {
  const [cmd, file] = process.argv.slice(2);
  const opt = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
  const { adminDb } = await import("../src/firebase.js");
  const db = adminDb();
  if (cmd === "backup") await backup(db, opt("--out") || join(homedir(), "tos-backups"));
  else if (cmd === "restore" && file) await restore(db, file, opt("--only")?.split(","), process.argv.includes("--yes"));
  else { console.error("usage: backup [--out dir] | restore <file> [--only a,b] [--yes]"); process.exit(1); }
  process.exit(0);
}

if (process.argv[1]?.endsWith("backup-firestore.js")) await main();
