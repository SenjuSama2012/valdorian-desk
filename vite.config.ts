import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

// Port 1420 matches devUrl in src-tauri/tauri.conf.json. Bind 127.0.0.1, not localhost.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(root, "src") },
  },
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    cors: false,
    fs: {
      strict: true,
      allow: [
        path.resolve(root, "index.html"),
        path.resolve(root, "src"),
        path.resolve(root, "public"),
        path.resolve(root, "node_modules"),
      ],
    },
    watch: {
      ignored: ["**/src-tauri/**", "**/core/**", "**/target/**"],
    },
  },
});
