import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3421",
        changeOrigin: true,
      },
    },
  },
  build: {
    target: ["es2020", "chrome80", "safari14"],
    cssTarget: "chrome80",
    outDir: "dist",
    emptyOutDir: true,
  },
});
