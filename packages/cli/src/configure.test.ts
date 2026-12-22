import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearStaleDevServerCaches,
  configureProject,
  runInit,
  syncGuidesToPublic,
} from "./init.js";

const tempDirectories: string[] = [];

function createProject(packageJson: Record<string, unknown>, files: Record<string, string> = {}): string {
  const directory = mkdtempSync(path.join(tmpdir(), "trail-configure-"));
  tempDirectories.push(directory);
  writeFileSync(path.join(directory, "package.json"), JSON.stringify(packageJson));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return directory;
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("syncGuidesToPublic", () => {
  it("copies the built catalog and releases into public/guides and replaces stale guides", () => {
    const directory = createProject(
      { name: "app" },
      {
        "dist/index.json": JSON.stringify([{ id: "CREATED" }]),
        "dist/releases/2099.01.01/CREATED.json": "{}",
        "public/guides/releases/old/STALE.json": "{}",
      },
    );

    const result = syncGuidesToPublic({ projectRoot: directory });

    expect(result.targetRoot).toBe(path.join(directory, "public", "guides"));
    expect(readFileSync(path.join(directory, "public/guides/index.json"), "utf8")).toContain("CREATED");
    expect(
      readFileSync(path.join(directory, "public/guides/releases/2099.01.01/CREATED.json"), "utf8"),
    ).toBe("{}");
    expect(existsSync(path.join(directory, "public/guides/releases/old/STALE.json"))).toBe(false);
  });
});

describe("clearStaleDevServerCaches", () => {
  it("removes Vite prebundle caches from Angular and node_modules", () => {
    const directory = createProject(
      { name: "app" },
      {
        ".angular/cache/22.3.0/app/dev-server/vite/deps/4lothru.js": "stale",
        "node_modules/.vite/deps/4lothru.js": "stale",
      },
    );

    const removed = clearStaleDevServerCaches(directory);

    expect(removed.length).toBeGreaterThanOrEqual(2);
    expect(existsSync(path.join(directory, ".angular/cache/22.3.0/app/dev-server/vite"))).toBe(false);
    expect(existsSync(path.join(directory, "node_modules", ".vite"))).toBe(false);
  });
});

describe("install-time configuration", () => {
  it("configures the Angular route, publishes built guides, and clears stale caches", async () => {
    const directory = createProject(
      { dependencies: { "@angular/core": "^20.0.0" } },
      {
        "angular.json": JSON.stringify({
          projects: {
            app: {
              sourceRoot: "src",
              architect: { build: { options: { browser: "src/main.ts" } } },
            },
          },
        }),
        "src/main.ts": [
          'import { bootstrapApplication } from "@angular/platform-browser";',
          'import { AppComponent } from "./app/app.component";',
          "",
          "bootstrapApplication(AppComponent);",
          "",
        ].join("\n"),
        "src/app/app.routes.ts": [
          "import { Routes } from '@angular/router';",
          "export const routes: Routes = [",
          "  { path: '**', redirectTo: 'unauthorized' },",
          "];",
          "",
        ].join("\n"),
        "dist/index.json": "[]",
        "dist/releases/2099.01.01/GUIDE.json": "{}",
        "4lothru.config.json": JSON.stringify({
          application: "browz",
          baseUrl: "http://localhost:4200",
        }),
        ".angular/cache/22.3.0/app/dev-server/vite/deps/4lothru.js": "stale",
      },
    );

    const result = configureProject(directory);

    expect(result.angularRoutes[0]?.changed).toBe(true);
    const routesSource = readFileSync(path.join(directory, "src/app/app.routes.ts"), "utf8");
    expect(routesSource).toContain("path: '4lothru'");
    expect(routesSource).toContain("children: []");
    expect(existsSync(path.join(directory, "public/guides/index.json"))).toBe(true);
    expect(existsSync(path.join(directory, "public/guides/releases/2099.01.01/GUIDE.json"))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(directory, "public/4lothru.config.json"), "utf8"))).toMatchObject({
      application: "browz",
      baseUrl: "http://localhost:4200",
    });
    expect(existsSync(path.join(directory, ".angular/cache/22.3.0/app/dev-server/vite"))).toBe(false);

    await runInit({ cwd: directory, fromInstall: true });
    const routes = readFileSync(path.join(directory, "src/app/app.routes.ts"), "utf8");
    expect(routes.match(/path: '4lothru'/g)).toHaveLength(1);
  });
});
