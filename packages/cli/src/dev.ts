import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { startApiServer, type ApiServerHandle } from "./api.js";

export interface DevServerOptions {
  cwd?: string;
  port?: number;
  host?: string;
  command?: string[];
}

interface PackageJsonShape {
  scripts?: Record<string, unknown>;
}

function readPackageJson(cwd: string): PackageJsonShape | null {
  const file = path.join(cwd, "package.json");
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as PackageJsonShape) : null;
  } catch {
    return null;
  }
}

export function detectPackageManager(cwd: string): "pnpm" | "yarn" | "npm" {
  if (existsSync(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(path.join(cwd, "yarn.lock"))) return "yarn";
  return "npm";
}

export function detectDevServerCommand(cwd: string): string[] | null {
  const pkg = readPackageJson(cwd);
  const scripts = pkg?.scripts;
  if (!scripts || typeof scripts !== "object") return null;
  for (const name of ["dev", "start", "serve"]) {
    const script = scripts[name];
    if (typeof script !== "string" || !script.trim()) continue;
    if (/\b4lothru\s+(?:dev|api)\b/.test(script)) continue;
    const pm = detectPackageManager(cwd);
    if (pm === "pnpm") return ["pnpm", "run", name];
    if (pm === "yarn") return ["yarn", name];
    return ["npm", "run", name];
  }
  return null;
}

async function apiAlreadyRunning(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/__4lothru/health`);
    if (!response.ok) return false;
    const body = (await response.json()) as { ok?: unknown };
    return body?.ok === true;
  } catch {
    return false;
  }
}

/**
 * Starts the local 4lothru file/short-link service and runs the application's
 * dev server alongside it. Closing the dev server shuts the service down too.
 */
export async function runDev(options: DevServerOptions = {}): Promise<number> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const port = options.port ?? 4317;
  const host = options.host ?? "127.0.0.1";
  const probeHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  const baseUrl = `http://${probeHost.includes(":") ? `[${probeHost}]` : probeHost}:${port}`;

  let server: ApiServerHandle | null = null;
  if (await apiAlreadyRunning(baseUrl)) {
    console.log(`4lothru short-link server already running on ${baseUrl}`);
  } else {
    try {
      server = await startApiServer({ cwd, port, host });
      console.log(`4lothru short-link server listening on ${server.url}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`4lothru short-link server could not start on ${baseUrl}: ${detail}`);
      console.warn("Continuing without it; evidence shares will fall back to compact self-contained links.");
    }
  }

  const command = options.command && options.command.length > 0 ? options.command : detectDevServerCommand(cwd);
  if (!command) {
    await server?.close();
    throw new Error("No dev server command was provided. Use `npx 4lothru dev -- <command>`.");
  }

  const pathWithLocalBin = `${path.join(cwd, "node_modules", ".bin")}${path.delimiter}${process.env.PATH ?? ""}`;
  const child = spawn(command[0]!, command.slice(1), {
    cwd,
    env: { ...process.env, PATH: pathWithLocalBin },
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  return await new Promise<number>((resolve) => {
    let finished = false;
    const onSigint = () => child.kill("SIGINT");
    const onSigterm = () => child.kill("SIGTERM");

    const finish = async (code: number): Promise<void> => {
      if (finished) return;
      finished = true;
      process.removeListener("SIGINT", onSigint);
      process.removeListener("SIGTERM", onSigterm);
      if (server) await server.close().catch(() => undefined);
      resolve(code);
    };

    process.once("SIGINT", onSigint);
    process.once("SIGTERM", onSigterm);
    child.once("error", (error) => {
      console.error(`Could not start "${command.join(" ")}": ${error.message}`);
      void finish(1);
    });
    child.once("exit", (code, signal) => {
      void finish(code ?? (signal ? 1 : 0));
    });
  });
}
