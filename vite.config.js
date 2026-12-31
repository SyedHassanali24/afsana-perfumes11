import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  base: "/",
  plugins: [react()],
  server: {
    // Run the Cloudflare Worker locally using npm run api.
    proxy: {
      "/api": { target: "http://localhost:8787", changeOrigin: true },
    },
  },
  build: {
    // Keep the storefront entry and the isolated Admin PWA as separate HTML apps.
    // Existing index.html remains the storefront; no existing route is reassigned.
    manifest: "admin-app-build-manifest.json",
    rollupOptions: {
      input: {
        storefront: resolve(projectRoot, "index.html"),
        adminApp: resolve(projectRoot, "admin-app/index.html"),
      },
    },
  },
});
