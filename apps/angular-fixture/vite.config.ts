import { defineConfig } from "vite";
import { guideDevServerPlugin } from "../../scripts/vite-guide-plugin";

export default defineConfig({
  plugins: [guideDevServerPlugin()],
  server: {
    port: 3002,
    proxy: { "/api": "http://localhost:8787" },
  },
  preview: { port: 3002 },
});
