import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const packagePath = resolve("packages/4lothru/package.json");
const packageJson = JSON.parse(readFileSync(packagePath, "utf8"));
const specifier = `${packageJson.name}@${packageJson.version}`;

try {
  execFileSync("npm", ["view", specifier, "version"], { stdio: "pipe" });
  console.log(`${specifier} is already published; skipping.`);
} catch (error) {
  const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  if (!output.includes("E404") && !output.includes("404 Not Found")) throw error;

  execFileSync("npm", ["publish", "--access", "public"], {
    cwd: resolve("packages/4lothru"),
    stdio: "inherit",
  });
}
