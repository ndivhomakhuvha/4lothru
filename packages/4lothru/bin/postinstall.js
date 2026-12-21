#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = process.env.INIT_CWD || process.cwd();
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

// Do not modify the 4lothru development workspace or transitive installs.
const isWorkspace =
  existsSync(path.join(cwd, "pnpm-workspace.yaml")) && existsSync(path.join(cwd, "packages/4lothru/package.json"));

if (isWorkspace || !isDirectDependency()) {
  process.exit(0);
}

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
if (!existsSync(cli)) process.exit(0);

// The CLI adds `import { Trail } from "4lothru"; void Trail.init();` to the
// detected React/Angular entry file, adds the public /4lothru route to Angular
// route tables, publishes built guides, clears stale dev-server caches, and
// then offers the guided config setup when running in an interactive terminal.
const result = spawnSync(process.execPath, [cli, "init", "--from-install"], {
  stdio: "inherit",
  cwd,
});

const isCi = Boolean(process.env.CI) || Boolean(process.env.CONTINUOUS_INTEGRATION);
const interactive = Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY) && !isCi;
if (!interactive && !existsSync(configFile)) {
  console.log(
    "4lothru installed. Restart any running dev server, then run `npx 4lothru init` to configure guides, checks, and nightly scans.",
  );
}

process.exit(result.status ?? 0);
