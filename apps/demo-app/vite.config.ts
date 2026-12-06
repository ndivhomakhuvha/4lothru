import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { guideDevServerPlugin } from "../../scripts/vite-guide-plugin";

export default defineConfig({
  plugins: [react(), guideDevServerPlugin()],
  // workspace packages rebuild their own dist via `tsup --watch`; excluding them
  // from dep pre-bundling stops Vite serving a stale cached bundle on edit.
  optimizeDeps: { exclude: ["4lothru", "@4lothru/sdk", "@4lothru/guide-schema"] },
  server: {
    port: 3001,
    strictPort: true,
    proxy: { "/api": "http://localhost:8787" },
  },
  preview: { port: 3001 },
});