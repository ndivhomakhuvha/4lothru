#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = process.env.INIT_CWD || process.cwd();
const isCi = Boolean(process.env.CI) || Boolean(process.env.CONTINUOUS_INTEGRATION);
const interactive = Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY) && !isCi;
const configFile = path.join(cwd, "4lothru.config.json");

function isDirectDependency() {
  try {
    const pkg = JSON.parse(readFileSync(path.join(cwd, "package.json"), "utf8"));
    return Boolean(
      pkg.dependencies?.["4lothru"] ||
        pkg.devDependencies?.["4lothru"] ||
        pkg.optionalDependencies?.["4lothru"],
    );
  } catch {
    return false;
  }
}

// Do not prompt inside the 4lothru development workspace, in CI, for transitive
// installs, or when the project already has a config. The explicit
// `4lothru init` command always works.
const isWorkspace =
  existsSync(path.join(cwd, "pnpm-workspace.yaml")) && existsSync(path.join(cwd, "packages/4lothru/package.json"));

if (isWorkspace || existsSync(configFile) || !interactive || !isDirectDependency()) {
  if (!isWorkspace && isDirectDependency()) {
    console.log("4lothru installed. Run `npx 4lothru init` to configure guides, checks, and nightly scans.");
  }
  process.exit(0);
}

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
if (!existsSync(cli)) process.exit(0);

const result = spawnSync(process.execPath, [cli, "init", "--from-install"], {
  stdio: "inherit",
  cwd,
});

process.exit(result.status ?? 0);
