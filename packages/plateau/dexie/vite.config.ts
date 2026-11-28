import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// PLATEAU_DIST=1 runs the page against the built package in dist/ (bun run build first).
const dist = process.env.PLATEAU_DIST === "1";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: {
    alias: [
      { find: "plateau-engine", replacement: fileURLToPath(new URL("../../../crates/engine/pkg/plateau_engine.js", import.meta.url)) },
      ...(dist ? [{ find: /^\.\.\/src\/index$/, replacement: fileURLToPath(new URL("../dist/index.js", import.meta.url)) }] : []),
    ],
  },
  server: { fs: { allow: [fileURLToPath(new URL("../../..", import.meta.url))] }, forwardConsole: false },
  worker: { format: "es" },
  build: { target: "es2022" },
  logLevel: "warn",
});
