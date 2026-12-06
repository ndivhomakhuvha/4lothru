import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  target: "es2019",
  dts: true,
  sourcemap: true,
  // Watch mode must not remove the last usable build before rebuilding.
  clean: !process.argv.includes("--watch"),
});
