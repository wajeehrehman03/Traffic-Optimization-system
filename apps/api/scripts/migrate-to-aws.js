// One-time move of the Firestore data and Firebase users to AWS (KAN-177): users are recreated in the Amplify Auth
// (Cognito) user pool with new passwords and their group, then the collections are copied into the Amplify Data
// (DynamoDB) tables in the stored form AppSync uses (JSON fields as maps, datetimes as ISO strings).
//
//   node scripts/migrate-to-aws.js                 dry run: reads Firestore, prints what would be written
//   node scripts/migrate-to-aws.js --yes           create users and write all tables
//   options: --only Intersection,Camera   --region ap-southeast-2   --accounts <file>
//            --api-id <AppSync API id> --user-pool <id>   (required when the account has several Amplify branches)
//
// Needs Firebase Admin credentials (GOOGLE_APPLICATION_CREDENTIALS) and AWS credentials (aws login). New passwords
// are written only to the accounts file (default ~/tos-secrets/test-accounts-aws.txt), never printed.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MODEL_FIELDS } from "@tos/shared/models";

// Firestore collection -> Amplify Data model. Transient collections (commands, snapshots, previews) are not moved:
// hourly aggregates already hold the snapshot totals.
export const COLLECTIONS = {
  intersections: "Intersection",
  cameras: "Camera",
  currentTrafficState: "TrafficState",
  settings: "Setting",
  hourlyAggregates: "HourlyAggregate",
  dailyAggregates: "DailyAggregate",
  signalEvents: "SignalEvent",
  anomalyAlerts: "AnomalyAlert",
  emergencyEvents: "EmergencyEvent",
  reports: "Report",
  auditLogs: "AuditLog",
};

const isTimestamp = (v) => v && typeof v.toMillis === "function";
const isGeoPoint = (v) => v && typeof v.latitude === "number" && typeof v.longitude === "number";
const toIso = (v) => {
  if (v == null) return null;
  if (isTimestamp(v)) return new Date(v.toMillis()).toISOString();
  const ms = typeof v === "number" ? v : Date.parse(v);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

// Nested values inside JSON fields: Timestamps become ISO strings, GeoPoints plain objects.
function plain(v) {
  if (isTimestamp(v)) return toIso(v);
  if (isGeoPoint(v)) return { lat: v.latitude, lng: v.longitude };
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

// Firestore document -> DynamoDB item of the model (only schema fields; old user ids mapped to Cognito subs).
export function toItem(model, id, data, { uidMap = {}, now = new Date().toISOString() } = {}) {
  const src = { ...data };
  if (model === "Intersection" && src.location) {
    const loc = plain(src.location);
    src.lat = loc.lat ?? loc.latitude;
    src.lng = loc.lng ?? loc.longitude;
  }
  if (model === "AnomalyAlert" || model === "SignalEvent") src.feed = "all";
  const item = { id, __typename: model };
  for (const f of MODEL_FIELDS[model]) {
    let v = src[f.name];
    if (v === undefined || v === null) continue;
    if (f.name === "expireAt") v = isTimestamp(v) ? Math.floor(v.toMillis() / 1000) : typeof v === "number" && v > 1e11 ? Math.floor(v / 1000) : v;
    else if (f.time) v = toIso(v);
    else if (f.json) v = plain(v);
    else if (typeof v === "string" && uidMap[v]) v = uidMap[v];
    else v = plain(v);
    if (v !== null && v !== undefined) item[f.name] = v;
  }
  const created = toIso(src.createdAt) || now;
  item.createdAt = created;
  item.updatedAt = toIso(src.updatedAt) || created;
  return item;
}

// Password accepted by the user pool policy (length 8+, lowercase, numbers).
export const newPassword = () => `${randomBytes(12).toString("base64url")}a7`;

async function findResources(region, { apiId, userPoolId } = {}) {
  const { DynamoDBClient, ListTablesCommand } = await import("@aws-sdk/client-dynamodb");
  const { CognitoIdentityProviderClient, ListUserPoolsCommand, ListUserPoolClientsCommand } = await import("@aws-sdk/client-cognito-identity-provider");
  const ddb = new DynamoDBClient({ region });
  const tables = [];
  let start;
  do {
    const out = await ddb.send(new ListTablesCommand({ ExclusiveStartTableName: start }));
    tables.push(...out.TableNames);
    start = out.LastEvaluatedTableName;
  } while (start);
  const apiIds = apiId ? [apiId] : [...new Set(tables.filter((t) => t.startsWith("Intersection-")).map((t) => t.split("-")[1]))];
  if (apiIds.length !== 1) throw new Error(`expected one Amplify Data API, found ${apiIds.length}`);
  const cognito = new CognitoIdentityProviderClient({ region });
  const pools = (await cognito.send(new ListUserPoolsCommand({ MaxResults: 60 }))).UserPools
    .filter((p) => (userPoolId ? p.Id === userPoolId : /amplifyAuthUserPool/i.test(p.Name)));
  if (pools.length !== 1) throw new Error(`expected one Amplify user pool, found ${pools.length}`);
  const clients = (await cognito.send(new ListUserPoolClientsCommand({ UserPoolId: pools[0].Id, MaxResults: 10 }))).UserPoolClients;
  return { ddb, table: (model) => `${model}-${apiIds[0]}-NONE`, userPoolId: pools[0].Id, clientId: clients[0]?.ClientId, cognito };
}

async function writeAll(ddb, table, items) {
  const { BatchWriteCommand, DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  const doc = DynamoDBDocumentClient.from(ddb, { marshallOptions: { removeUndefinedValues: true } });
  for (let k = 0; k < items.length; k += 25) {
    let req = { [table]: items.slice(k, k + 25).map((Item) => ({ PutRequest: { Item } })) };
    for (let attempt = 0; req && Object.keys(req).length; attempt++) {
      const out = await doc.send(new BatchWriteCommand({ RequestItems: req }));
      req = out.UnprocessedItems && Object.keys(out.UnprocessedItems).length ? out.UnprocessedItems : null;
      if (req) await new Promise((r) => setTimeout(r, 200 * 2 ** Math.min(attempt, 5)));
    }
  }
}

async function main() {
  const opt = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
  const yes = process.argv.includes("--yes");
  const only = opt("--only")?.split(",");
  const region = opt("--region") || process.env.AWS_REGION || "ap-southeast-2";
  const accountsFile = opt("--accounts") || join(homedir(), "tos-secrets", "test-accounts-aws.txt");

  const { adminDb } = await import("../src/firebase.js");
  const fs = adminDb();
  const aws = await findResources(region, { apiId: opt("--api-id"), userPoolId: opt("--user-pool") });
  console.log(`target: user pool ${aws.userPoolId}, tables ${aws.table("*")} (${yes ? "WRITE" : "dry run"})`);

  // 1. Users -> Cognito + UserProfile (old uid -> new sub for references in the data).
  const uidMap = {};
  const profiles = [];
  const accounts = [];
  if (!only || only.includes("UserProfile")) {
    const { cognitoAuth } = await import("../src/cognitoAuth.js");
    const auth = cognitoAuth({ userPoolId: aws.userPoolId, clientId: aws.clientId, cognito: aws.cognito, getProfile: async () => null });
    for (const d of (await fs.collection("users").get()).docs) {
      const u = d.data();
      if (!u.email) continue;
      console.log(`user ${u.role || "?"} (${u.active === false ? "disabled" : "active"})`);
      if (!yes) continue;
      const password = newPassword();
      let uid;
      try {
        ({ uid } = await auth.createUser({ email: u.email, password, displayName: u.displayName }));
      } catch (err) {
        if (err.code !== "auth/email-already-exists") throw err;
        const { AdminGetUserCommand, AdminSetUserPasswordCommand } = await import("@aws-sdk/client-cognito-identity-provider");
        const got = await aws.cognito.send(new AdminGetUserCommand({ UserPoolId: aws.userPoolId, Username: u.email }));
        uid = got.UserAttributes.find((a) => a.Name === "sub").Value;
        await aws.cognito.send(new AdminSetUserPasswordCommand({ UserPoolId: aws.userPoolId, Username: uid, Password: password, Permanent: true }));
      }
      if (u.role) await auth.setCustomUserClaims(uid, { role: u.role });
      if (u.active === false) await auth.updateUser(uid, { disabled: true });
      uidMap[d.id] = uid;
      profiles.push(toItem("UserProfile", uid, { ...u, revokeTime: null }));
      accounts.push(`${u.role || "NONE"} ${u.email} ${password}`);
    }
    if (yes) {
      await writeAll(aws.ddb, aws.table("UserProfile"), profiles);
      writeFileSync(accountsFile, `TOS test accounts on AWS (Cognito ${aws.userPoolId}) - role email password\n${accounts.join("\n")}\n`);
      console.log(`UserProfile: ${profiles.length} written; passwords saved to ${accountsFile}`);
    }
  }

  // 2. Collections -> tables.
  for (const [col, model] of Object.entries(COLLECTIONS)) {
    if (only && !only.includes(model)) continue;
    const snap = await fs.collection(col).get();
    const items = snap.docs.map((d) => toItem(model, d.id, d.data(), { uidMap }));
    console.log(`${col} -> ${model}: ${items.length}`);
    if (yes && items.length) await writeAll(aws.ddb, aws.table(model), items);
  }
  process.exit(0);
}

if (process.argv[1]?.endsWith("migrate-to-aws.js")) await main();
