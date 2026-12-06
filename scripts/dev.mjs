import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const children = new Set();
let shuttingDown = false;

function terminate(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;

  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return;
  }

  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    // The child may have exited between the status check and the signal.
  }
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) terminate(child);
  setTimeout(() => {
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      } else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // The child may have exited during graceful shutdown.
        }
      }
    }
    process.exit(code);
  }, 1000);
}

process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));

const root = fileURLToPath(new URL("../", import.meta.url));
const path = (relative) => join(root, relative);

function startNode(name, cwd, script, args = []) {
  const child = spawn(process.execPath, [path(script), ...args], {
    cwd: path(cwd),
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });

  child.stdout.on("data", (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[${name}] ${chunk}`));
  children.add(child);
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (!shuttingDown && (code ?? 1) !== 0) {
      process.stderr.write(`[${name}] exited with ${signal ?? `code ${code}`}\n`);
      shutdown(1);
    }
  });
}

startNode("schema", "packages/guide-schema", "packages/guide-schema/node_modules/tsup/dist/cli-default.js", [
  "--watch",
]);
startNode("sdk", "packages/sdk", "packages/sdk/node_modules/tsup/dist/cli-default.js", ["--watch"]);
startNode("viewer", "apps/viewer", "apps/viewer/node_modules/vite/bin/vite.js");
startNode("demo", "apps/demo-app", "apps/demo-app/node_modules/vite/bin/vite.js", ["--port", "3001"]);
startNode("angular", "apps/angular-fixture", "apps/angular-fixture/node_modules/vite/bin/vite.js", [
  "--port",
  "3002",
]);
startNode("runs", ".", "apps/run-server/server.mjs");
