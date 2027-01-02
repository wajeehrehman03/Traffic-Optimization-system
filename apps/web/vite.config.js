import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// `vite preview` sends the same security headers as Amplify Hosting (customHttp.yml at the repository root), so local
// end-to-end runs enforce the production CSP (KAN-206). The dev server does not: React refresh needs inline scripts.
export function securityHeaders(file = join(dirname(fileURLToPath(import.meta.url)), "../../customHttp.yml")) {
  try {
    const text = readFileSync(file, "utf-8");
    return Object.fromEntries([...text.matchAll(/- key: (\S+)\s*\n\s*value: "?(.*?)"?\s*$/gm)].map((m) => [m[1], m[2]]));
  } catch {
    return {};
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  preview: { headers: securityHeaders() },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/setupTests.js"],
  },
});
