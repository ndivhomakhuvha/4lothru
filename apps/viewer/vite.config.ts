import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { guideDevServerPlugin, sdkGlobalPlugin } from "../../scripts/vite-guide-plugin";

export default defineConfig({
  // `FOUR_LOTHRU_GUIDES_RELEASES` lets another project point the dev server at
  // its own `guides/releases/` directory without copying YAML into this repo.
  plugins: [react(), guideDevServerPlugin(process.env.FOUR_LOTHRU_GUIDES_RELEASES), sdkGlobalPlugin()],
  // workspace packages rebuild their own dist via `tsup --watch`; excluding them
  // from dep pre-bundling stops Vite serving a stale cached bundle on edit.
  optimizeDeps: { exclude: ["@4lothru/sdk", "@4lothru/guide-schema"] },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: { port: 5173 },
});
