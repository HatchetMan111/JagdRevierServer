import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8801",
      "/health": "http://127.0.0.1:8801",
      "/manifest.webmanifest": "http://127.0.0.1:8801",
      "/sw.js": "http://127.0.0.1:8801",
      "/icons": "http://127.0.0.1:8801",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
