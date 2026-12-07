import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export function normalizeCloudApiUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("A cloud API URL is required to publish guides.");

  const local = /^(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(trimmed);
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `${local ? "http" : "https"}://${trimmed}`;
  const url = new URL(withScheme);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("The cloud API URL must use http or https.");
  }
  return withScheme;
}

function ensureGitignored(cwd: string, name: string): void {
  const file = path.join(cwd, ".gitignore");
  const content = existsSync(file) ? readFileSync(file, "utf8") : "";
  const patterns = content.split(/\r?\n/).map((line) => line.trim());
  const covered =
    patterns.includes(name) ||
    patterns.includes(".env*") ||
    (name.endsWith(".local") && patterns.includes("*.local"));
  if (covered) return;

  const separator = content ? (content.endsWith("\n") ? "\n" : "\n\n") : "";
  writeFileSync(file, `${content}${separator}# 4lothru cloud credentials\n${name}\n`);
}

/** Writes values to .env.local, replacing existing keys, and keeps the file gitignored. */
export function writeEnvValues(cwd: string, values: Record<string, string>): string {
  const envFile = path.join(cwd, ".env.local");
  let content = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";

  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, "m");
    content = pattern.test(content)
      ? content.replace(pattern, line)
      : `${content}${content && !content.endsWith("\n") ? "\n" : ""}${line}\n`;
  }

  writeFileSync(envFile, content);
  ensureGitignored(cwd, ".env.local");
  return envFile;
}
