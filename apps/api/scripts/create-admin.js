// One-time bootstrap of the first ADMIN account (run locally; never deployed).
// Usage: node scripts/create-admin.js <email> <displayName>
// The password is read from the TOS_ADMIN_PASSWORD environment variable so it never appears in shell history.
import { adminAuth, adminDb } from "../src/firebase.js";
import { firestoreStore } from "../src/store.js";

const [email, displayName = "TOS Administrator"] = process.argv.slice(2);
const password = process.env.TOS_ADMIN_PASSWORD;
if (!email || !password) {
  console.error("Usage: TOS_ADMIN_PASSWORD=... node scripts/create-admin.js <email> [displayName]");
  process.exit(1);
}

const auth = adminAuth();
const store = firestoreStore(adminDb());
const user = await auth.createUser({ email, password, displayName });
await auth.setCustomUserClaims(user.uid, { role: "ADMIN" });
await store.setUser(user.uid, { email, displayName, role: "ADMIN", active: true, revokeTime: null });
await store.addAudit({ actorUid: "bootstrap", actorRole: "SYSTEM", action: "USER_CREATED", target: `users/${user.uid}`, details: { role: "ADMIN" } });
console.log(`Created ADMIN ${email} (${user.uid})`);
