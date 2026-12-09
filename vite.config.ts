import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// error reports carry the deployed commit (Vercel sets VERCEL_GIT_COMMIT_SHA at build time)
process.env.VITE_SENTRY_RELEASE ||= process.env.VERCEL_GIT_COMMIT_SHA || "";
export default defineConfig({ plugins: [react()] });
