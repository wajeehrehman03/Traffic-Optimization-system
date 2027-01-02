// Uploads the demo traffic clips and their precomputed detections to the Amplify Storage bucket (KAN-180) and points
// each demo camera at its clip. The next Amplify build copies demo/ into the site (/media/...). Runs with the account owner's AWS credentials (aws login), never in CI.
//
//   node scripts/upload-demo-media.mjs --media <dir with *.mp4 and detections/*.detections.json> [--assign] [--dry-run]
//
// Bucket and region come from amplify_outputs.json (npx ampx generate outputs --app-id <id> --branch main).
// Uploads use the AWS CLI (`--aws <path>` if it is not on PATH), so the repository needs no extra S3 SDK.
// --assign sets Camera.demoVideo = "demo/videos/<clip>" for the demo cameras in the order of --clips (or all clips);
// --api-id <AppSync API id> picks the backend when the account has several Amplify branches.
// --also <id,...> includes other cameras in the rotation (e.g. --also CAM-001-N for the worker camera's fallback clip).
// --scenarios <json> assigns clips by what they show instead of round-robin (KAN-205): { "CAM-007-N": { "clip":
// "x-360.mp4", "scenario": "emergency" }, ... }; cameras it does not list keep the round-robin clip and no scenario.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const has = (k) => process.argv.includes(k);

export function planUploads(mediaDir, clips) {
  const names = clips?.length ? clips : readdirSync(mediaDir).filter((f) => f.endsWith(".mp4")).sort();
  return names.flatMap((clip) => {
    const stem = basename(clip, ".mp4");
    const det = join(mediaDir, "detections", `${stem}.detections.json`);
    return [
      { file: join(mediaDir, clip), key: `demo/videos/${clip}`, type: "video/mp4" },
      ...(existsSync(det) ? [{ file: det, key: `demo/detections/${stem}.detections.json`, type: "application/json" }] : []),
    ];
  });
}

// Demo cameras get clips round-robin (cameras sorted by id), so neighbouring junctions show different footage.
export function assignClips(cameraIds, clipKeys, scenarios = {}) {
  return [...cameraIds].sort().map((id, k) => (scenarios[id]
    ? { id, demoVideo: `demo/videos/${scenarios[id].clip}`, demoScenario: scenarios[id].scenario }
    : { id, demoVideo: clipKeys[k % clipKeys.length] }));
}

async function main() {
  const media = arg("--media");
  if (!media) throw new Error("--media <dir> is required");
  const clips = arg("--clips")?.split(",");
  const outputs = JSON.parse(readFileSync(arg("--outputs", "amplify_outputs.json"), "utf-8"));
  const { bucket_name: bucket, aws_region: region } = outputs.storage;
  const uploads = planUploads(media, clips);
  console.log(`bucket ${bucket} (${region}): ${uploads.length} objects${has("--dry-run") ? " (dry run)" : ""}`);

  const aws = arg("--aws", "aws");
  for (const u of uploads) {
    console.log(`  ${u.key}`);
    if (!has("--dry-run")) {
      execFileSync(aws, ["s3", "cp", u.file, `s3://${bucket}/${u.key}`, "--region", region, "--content-type", u.type,
        "--cache-control", "public, max-age=86400", "--only-show-errors"], { stdio: "inherit" });
    }
  }

  if (has("--assign")) {
    const { DynamoDBClient, ScanCommand, UpdateItemCommand, ListTablesCommand } = await import("@aws-sdk/client-dynamodb");
    const ddb = new DynamoDBClient({ region });
    // Camera table of the target backend: --api-id, or the only Amplify Camera table in the account.
    const tables = (await ddb.send(new ListTablesCommand({}))).TableNames.filter((t) => /^Camera-[a-z0-9]+-NONE$/.test(t));
    const apiId = arg("--api-id");
    const table = apiId ? `Camera-${apiId}-NONE` : tables.length === 1 ? tables[0] : null;
    if (!table) throw new Error(`several Camera tables (${tables.join(", ")}): pass --api-id`);
    const items = (await ddb.send(new ScanCommand({ TableName: table, ProjectionExpression: "id, scheme" }))).Items;
    // --also adds cameras that are not demo cameras but play a clip as fallback (e.g. CAM-001-N without its worker).
    const also = arg("--also", "").split(",").map((s) => s.trim()).filter((id) => id && items.some((i) => i.id.S === id));
    const demo = [...items.filter((i) => i.scheme?.S === "demo").map((i) => i.id.S), ...also];
    const keys = uploads.filter((u) => u.type === "video/mp4").map((u) => u.key);
    const scenarios = arg("--scenarios") ? JSON.parse(readFileSync(arg("--scenarios"), "utf-8")) : {};
    const missing = Object.values(scenarios).map((v) => `demo/videos/${v.clip}`).filter((k) => !keys.includes(k));
    if (missing.length) throw new Error(`scenario clips not in --media: ${missing.join(", ")}`);
    for (const { id, demoVideo, demoScenario } of assignClips(demo, keys, scenarios)) {
      console.log(`  ${id} -> ${demoVideo}${demoScenario ? ` (${demoScenario})` : ""}`);
      if (!has("--dry-run")) {
        await ddb.send(new UpdateItemCommand({ TableName: table, Key: { id: { S: id } },
          UpdateExpression: demoScenario ? "SET demoVideo = :v, demoScenario = :s, updatedAt = :t" : "SET demoVideo = :v, updatedAt = :t REMOVE demoScenario",
          ExpressionAttributeValues: { ":v": { S: demoVideo }, ":t": { S: new Date().toISOString() }, ...(demoScenario ? { ":s": { S: demoScenario } } : {}) } }));
      }
    }
  }
}

if (process.argv[1]?.endsWith("upload-demo-media.mjs")) await main();
