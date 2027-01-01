import { defineFunction, secret } from "@aws-amplify/backend";

// The Express API (apps/api) as an Amplify Function behind a Lambda Function URL (KAN-174): dashboard routes
// (Cognito ID tokens) and the worker uplink (worker token). Replaces the Vercel API project.
export const api = defineFunction({
  name: "tos-api",
  entry: "./handler.ts",
  runtime: 22,
  memoryMB: 1024,
  timeoutSeconds: 30,
  resourceGroupName: "data",
  environment: {
    WORKER_TOKEN: secret("WORKER_TOKEN"),
    CORS_ORIGINS: process.env.TOS_CORS_ORIGINS || "http://localhost:5173",
  },
});
