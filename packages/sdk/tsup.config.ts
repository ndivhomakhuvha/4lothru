import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: { index: "src/index.ts" },
    format: ["esm"],
    target: "es2019",
    dts: true,
    sourcemap: true,
    // Watch mode must not remove the last usable build before rebuilding.
    clean: !process.argv.includes("--watch"),
  },
  {
    // Bundled + minified global build for plain HTML/JS pages with no module loader.
    entry: { index: "src/index.ts" },
    format: ["iife"],
    globalName: "TrailSDK",
    target: "es2019",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    dts: false,
    sourcemap: true,
    minify: true,
    clean: false,
    outExtension: () => ({ js: ".global.js" }),
  },
]);
