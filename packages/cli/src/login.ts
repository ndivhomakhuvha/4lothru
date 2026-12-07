import { createInterface } from "node:readline/promises";
import { loadCheckConfig } from "./check.js";
import { normalizeCloudApiUrl, writeEnvValues } from "./cloud.js";

export interface LoginOptions {
  cwd?: string;
  apiUrl?: string;
  email?: string;
  password?: string;
  workspace?: string;
}

interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: string;
}

export interface LoginResult {
  apiUrl: string;
  workspace: Workspace;
  apiKey: string;
  envFile: string;
}

async function ask(
  rl: ReturnType<typeof createInterface>,
  question: string,
  defaultValue: string,
): Promise<string> {
  const hint = defaultValue ? ` (${defaultValue})` : "";
  const answer = (await rl.question(`${question}${hint}: `)).trim();
  return answer || defaultValue;
}

function readSecret(question: string): Promise<string> {
  if (!process.stdin.isTTY) return Promise.reject(new Error("No interactive terminal available for the password."));

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(wasRaw ?? false);
      stdin.pause();
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("Cancelled."));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        value += char;
      }
    };

    stdin.on("data", onData);
  });
}

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed with ${response.status}.`);
  return body;
}

function sessionCookie(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const raw = headers.getSetCookie?.()[0] ?? response.headers.get("set-cookie") ?? "";
  const cookie = raw.split(";")[0]?.trim();
  if (!cookie) throw new Error("The cloud API did not return a session cookie.");
  return cookie;
}

/** Signs in, fetches a workspace key, and saves it to .env.local. */
export async function runLogin(options: LoginOptions = {}): Promise<LoginResult> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadCheckConfig(cwd);
  const interactive = Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY);

  let rl: ReturnType<typeof createInterface> | undefined;
  const prompt = async (question: string, defaultValue: string): Promise<string> => {
    if (!interactive) throw new Error("No interactive terminal available. Pass --email and use init --cloud for CI.");
    rl ??= createInterface({ input: process.stdin, output: process.stdout });
    return ask(rl, question, defaultValue);
  };

  try {
    let apiUrl = options.apiUrl ?? process.env.GUIDE_CLOUD_API_URL ?? config.cloud?.apiUrl ?? "";
    if (!apiUrl) apiUrl = await prompt("Cloud API URL", "http://localhost:8788");
    apiUrl = normalizeCloudApiUrl(apiUrl);

    const email = options.email ?? (await prompt("Email", "")).trim();
    if (!email) throw new Error("An email address is required.");

    let password = options.password;
    if (password === undefined) {
      if (!interactive) throw new Error("No interactive terminal available for the password.");
      rl?.close();
      rl = undefined;
      password = await readSecret("Password: ");
    }
    if (!password) throw new Error("A password is required.");

    const loginResponse = await fetch(`${apiUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!loginResponse.ok) {
      const body = (await loginResponse.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Sign in failed with ${loginResponse.status}.`);
    }
    const cookie = sessionCookie(loginResponse);

    const workspaces = await readJson<Workspace[]>(
      await fetch(`${apiUrl}/api/workspaces`, { headers: { cookie } }),
    );
    const keyable = workspaces.filter((workspace) => workspace.role === "owner" || workspace.role === "admin");
    if (keyable.length === 0) {
      throw new Error("No workspace where you are an owner or admin was found.");
    }

    let workspace: Workspace | undefined;
    if (options.workspace) {
      const query = options.workspace.trim().toLowerCase();
      workspace = keyable.find(
        (entry) =>
          entry.id === options.workspace ||
          entry.slug.toLowerCase() === query ||
          entry.name.toLowerCase() === query,
      );
      if (!workspace) throw new Error(`Workspace "${options.workspace}" was not found.`);
    } else if (keyable.length === 1) {
      workspace = keyable[0];
    } else {
      console.log("Workspaces:");
      keyable.forEach((entry, index) => console.log(`  ${index + 1}. ${entry.name} (${entry.slug})`));
      const answer = await prompt("Workspace number", "1");
      workspace = keyable[Number(answer) - 1] ?? keyable[0];
    }
    if (!workspace) throw new Error("No workspace selected.");

    const { apiKey } = await readJson<{ apiKey: string }>(
      await fetch(`${apiUrl}/api/workspaces/${encodeURIComponent(workspace.id)}/key`, {
        headers: { cookie },
      }),
    );

    const envFile = writeEnvValues(cwd, {
      GUIDE_CLOUD_API_URL: apiUrl,
      GUIDE_CLOUD_API_KEY: apiKey,
    });

    return { apiUrl, workspace, apiKey, envFile };
  } finally {
    rl?.close();
  }
}
