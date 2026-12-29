import { defineConfig } from "vitest/config";

// Integration tests run inside the Firebase Emulator Suite (npm run test:integration from the repo root).
export default defineConfig({
  test: {
    include: ["test-integration/**/*.it.js"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
