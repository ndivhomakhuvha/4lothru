import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const children = new Set();
let shuttingDown = false;

function start(name, command, args, env) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: ["inherit", "pipe", "pipe"],
    env: { ...process.env, ...env },
    detached: process.platform !== "win32",
  });
  child.stdout.on("data", (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[${name}] ${chunk}`));
  child.once("exit", (code) => {
    children.delete(child);
    if (!shuttingDown && code) shutdown(1);
  });
  children.add(child);
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    try {
      if (process.platform === "win32") child.kill();
      else process.kill(-child.pid, "SIGTERM");
    } catch {
      // The child may already be gone.
    }
  }
  setTimeout(() => process.exit(code), 500);
}

process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));

start("cloud", "pnpm", ["--filter", "@4lothru/cloud", "dev"], {});
start("viewer", "pnpm", ["--filter", "@4lothru/viewer", "dev"], {
  CLOUD_API_URL: process.env.CLOUD_API_URL ?? "http://localhost:8788",
  VITE_CLOUD_API_URL: process.env.CLOUD_API_URL ?? "http://localhost:8788",
  VITE_CLOUD_MODE: "true",
});
start("demo", "pnpm", ["--filter", "@4lothru/demo-app", "dev"], {});
