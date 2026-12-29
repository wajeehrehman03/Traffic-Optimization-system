// Vercel entry point: Vercel detects the default-exported Express app and runs it as one Vercel Function.
import { createApp } from "./app.js";

const app = createApp();
export default app;
