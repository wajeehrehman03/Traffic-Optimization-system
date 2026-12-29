// Firebase Admin SDK, initialised lazily so tests can run without credentials.
// Locally the SDK talks to the Emulator Suite when FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are set.
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function app() {
  if (getApps().length) return getApps()[0];
  const projectId = process.env.FIREBASE_PROJECT_ID || "tos-fyp";
  const { FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: privateKey } = process.env;
  return initializeApp(
    clientEmail && privateKey
      ? { projectId, credential: cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") }) }
      : { projectId },
  );
}

export const adminAuth = () => getAuth(app());
export const adminDb = () => getFirestore(app());
