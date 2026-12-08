import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", chunkSizeWarningLimit: 1500 },
  server: {
    // `npm run dev` serves the front end; run `npx wrangler dev` alongside for /api.
    proxy: { "/api": "http://localhost:8787" },
  },
});
