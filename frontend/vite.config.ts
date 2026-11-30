import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Dev only: /api is proxied to the FastAPI backend on :8000, so the
// browser sees one origin (no CORS in dev). In production the API
// base comes from VITE_API_URL (see src/lib/client.ts).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
});
