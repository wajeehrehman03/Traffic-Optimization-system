// Firebase client SDK. Configuration values are public web settings (security comes from Rules and the API).
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

const env = import.meta.env;
const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || "demo-key",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "tos-fyp.firebaseapp.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "tos-fyp",
  appId: env.VITE_FIREBASE_APP_ID || undefined,
});

export const auth = getAuth(app);
export const db = getFirestore(app);

if (env.VITE_USE_EMULATORS === "true") {
  connectAuthEmulator(auth, "http://localhost:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "localhost", 8080);
}
