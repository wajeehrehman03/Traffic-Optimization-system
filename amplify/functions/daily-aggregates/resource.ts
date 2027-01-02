import { defineFunction } from "@aws-amplify/backend";

// Daily aggregates job (HR-02) on an EventBridge schedule: 19:30 UTC = 00:30 Asia/Karachi. Replaces Vercel Cron.
export const dailyAggregates = defineFunction({
  name: "daily-aggregates",
  entry: "./handler.ts",
  runtime: 22,
  memoryMB: 512,
  timeoutSeconds: 300,
  resourceGroupName: "data",
  schedule: "30 19 * * ? *",
});
