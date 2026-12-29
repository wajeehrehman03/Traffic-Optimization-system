// Shared setup for emulator integration tests: real Admin SDK + real Express app + Firebase client SDK.
// Passwords here are throwaway values for the local Auth emulator only.
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

export const PROJECT_ID = "demo-tos-it";
process.env.FIREBASE_PROJECT_ID = PROJECT_ID;
delete process.env.FIREBASE_CLIENT_EMAIL;
delete process.env.FIREBASE_PRIVATE_KEY;

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!AUTH_HOST || !FS_HOST) throw new Error("Run through `npm run test:integration` (needs the Firebase emulators).");

export const TEST_PASSWORD = "emulator-only-Pass1";

const { adminAuth, adminDb } = await import("../src/firebase.js");
const { firestoreStore } = await import("../src/store.js");
const { createApp } = await import("../src/app.js");
export const auth = adminAuth();
export const db = adminDb();
export const app = createApp({ deps: { auth, store: firestoreStore(db) } });

export async function resetEmulators() {
  await fetch(`http://${FS_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: "DELETE" });
}

// Creates a Firebase user with a role claim and a users/{uid} profile, as POST /api/admin/users does.
export async function createUser(name, role, { disabled = false } = {}) {
  const email = `${name}@tos.test`;
  const user = await auth.createUser({ email, password: TEST_PASSWORD, displayName: name, disabled });
  await auth.setCustomUserClaims(user.uid, { role });
  await db.collection("users").doc(user.uid).set({ email, displayName: name, role, active: !disabled, revokeTime: null });
  return { uid: user.uid, email };
}

// A browser-like Firebase client connected to the emulators.
export function client(label) {
  const fb = initializeApp({ apiKey: "demo-key", projectId: PROJECT_ID }, `${label}-${Math.random()}`);
  const cAuth = getAuth(fb);
  connectAuthEmulator(cAuth, `http://${AUTH_HOST}`, { disableWarnings: true });
  const cDb = getFirestore(fb);
  const [host, port] = FS_HOST.split(":");
  connectFirestoreEmulator(cDb, host, Number(port));
  return {
    auth: cAuth,
    db: cDb,
    signIn: (email, password = TEST_PASSWORD) => signInWithEmailAndPassword(cAuth, email, password),
    signOut: () => signOut(cAuth),
    token: () => cAuth.currentUser.getIdToken(true),
    close: () => deleteApp(fb),
  };
}
