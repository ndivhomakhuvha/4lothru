import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  detectFrameworkEntries,
  instrumentAngularRoutesSource,
  instrumentAngularViewerRoute,
  instrumentFrameworkEntry,
  instrumentSource,
  runInit,
} from "./init.js";

const tempDirectories: string[] = [];

function createProject(packageJson: Record<string, unknown>, files: Record<string, string> = {}): string {
  const directory = mkdtempSync(path.join(tmpdir(), "trail-instrument-"));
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

describe("instrumentSource", () => {
  it("adds the import and init call to a Vite React entry", () => {
    const source = [
      'import { createRoot } from "react-dom/client";',
      'import App from "./App";',
      "",
      'createRoot(document.getElementById("root")!).render(<App />);',
      "",
    ].join("\n");

    const result = instrumentSource(source);

    expect(result.changed).toBe(true);
    expect(result.content).toBe(
      [
        'import { Trail } from "4lothru";',
        'import { createRoot } from "react-dom/client";',
        'import App from "./App";',
        "void Trail.init();",
        "",
        'createRoot(document.getElementById("root")!).render(<App />);',
        "",
      ].join("\n"),
    );
  });

  it("keeps client directives at the top of the file", () => {
    const source = ['"use client";', "", 'import App from "./App";', "export default App;", ""].join("\n");

    const result = instrumentSource(source);

    expect(result.content).toBe(
      [
        '"use client";',
        "",
        'import { Trail } from "4lothru";',
        'import App from "./App";',
        "void Trail.init();",
        "export default App;",
        "",
      ].join("\n"),
    );
  });

  it("is idempotent and does not duplicate an existing init call", () => {
    const once = instrumentSource('import App from "./App";\nrender(App);\n');
    const twice = instrumentSource(once.content);

    expect(twice.changed).toBe(false);
    expect(twice.content).toBe(once.content);

    const manual = instrumentSource(
      'import { Trail } from "4lothru";\nimport App from "./App";\n\nvoid Trail.init();\n\nrender(App);\n',
    );
    expect(manual.changed).toBe(false);
  });

  it("does not add a static import when Trail is lazily initialized with a dynamic import", () => {
    const source = [
      'import { bootstrapApplication } from "@angular/platform-browser";',
      'import { AppComponent } from "./app/app.component";',
      "",
      "if (shouldInitTrail()) {",
      "  void import('4lothru')",
      "    .then(({Trail}) => Trail.init())",
      "    .finally(() => bootstrapApplication(AppComponent));",
      "} else {",
      "  bootstrapApplication(AppComponent);",
      "}",
      "",
    ].join("\n");

    const result = instrumentSource(source);

    expect(result.changed).toBe(false);
    expect(result.content).toBe(source);
  });

  it("ignores type-only imports when deciding whether a runtime Trail import exists", () => {
    const source = [
      'import type { Trail as TrailSdk } from "4lothru";',
      'import { bootstrapApplication } from "@angular/platform-browser";',
      "",
      "bootstrapApplication(AppComponent);",
      "",
    ].join("\n");

    const result = instrumentSource(source);

    expect(result.changed).toBe(true);
    expect(result.content).toContain('import { Trail } from "4lothru";');
    expect(result.content).toContain("void Trail.init();");
  });

  it("handles multiline imports and files without imports", () => {
    const multiline = [
      "import {",
      "  createRoot,",
      '} from "react-dom/client";',
      "",
      "createRoot(document.body);",
      "",
    ].join("\n");
    const result = instrumentSource(multiline);
    expect(result.content).toContain('import { Trail } from "4lothru";\nimport {');
    expect(result.content).toContain("void Trail.init();\n\ncreateRoot(");

    const plain = instrumentSource("bootstrap();\n");
    expect(plain.content).toBe(
      ['import { Trail } from "4lothru";', "void Trail.init();", "bootstrap();", ""].join("\n"),
    );
  });

  it("preserves CRLF line endings", () => {
    const source = 'import App from "./App";\r\ncreateRoot(App);\r\n';
    const result = instrumentSource(source);
    expect(result.content).toBe(
      'import { Trail } from "4lothru";\r\nimport App from "./App";\r\nvoid Trail.init();\r\ncreateRoot(App);\r\n',
    );
  });
});

describe("detectFrameworkEntries", () => {
  it("detects the Vite React entry from index.html", () => {
    const directory = createProject(
      { dependencies: { react: "^18.0.0", "react-dom": "^18.0.0" }, devDependencies: { vite: "^5.0.0" } },
      {
        "index.html": '<script type="module" src="/src/main.tsx"></script>',
        "src/main.tsx": 'import App from "./App";\n',
      },
    );

    const detected = detectFrameworkEntries(directory);
    expect(detected.framework).toBe("react");
    expect(detected.files).toEqual([path.join(directory, "src/main.tsx")]);
  });

  it("detects Create React App's src/index.tsx", () => {
    const directory = createProject(
      { dependencies: { react: "^18.0.0", "react-scripts": "5.0.1" } },
      { "src/index.tsx": 'import App from "./App";\n' },
    );

    const detected = detectFrameworkEntries(directory);
    expect(detected.framework).toBe("react");
    expect(detected.files).toEqual([path.join(directory, "src/index.tsx")]);
  });

  it("detects Angular's main file from angular.json", () => {
    const directory = createProject(
      { dependencies: { "@angular/core": "^17.0.0" } },
      {
        "angular.json": JSON.stringify({
          projects: {
            app: {
              architect: {
                build: {
                  options: { main: "src/main.ts" },
                },
              },
            },
          },
        }),
        "src/main.ts": 'import { bootstrapApplication } from "@angular/platform-browser";\n',
      },
    );

    const detected = detectFrameworkEntries(directory);
    expect(detected.framework).toBe("angular");
    expect(detected.files).toEqual([path.join(directory, "src/main.ts")]);
  });
});

describe("instrumentAngularRoutesSource", () => {
  it("adds the public /4lothru route before existing routes and wildcards", () => {
    const source = [
      "import { Routes } from '@angular/router';",
      "",
      "export const routes: Routes = [",
      "  {",
      "    path: '',",
      "    loadComponent: () => import('./home').then((m) => m.Home),",
      "  },",
      "  {",
      "    path: '**',",
      "    redirectTo: 'unauthorized',",
      "  },",
      "];",
      "",
    ].join("\n");

    const result = instrumentAngularRoutesSource(source);

    expect(result.matched).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.content).toContain(
      [
        "export const routes: Routes = [",
        "  {",
        "    path: '4lothru',",
        "    pathMatch: 'full',",
        "    children: [],",
        "  },",
        "  {",
        "    path: '',",
      ].join("\n"),
    );
    expect(result.content.indexOf("path: '4lothru'")).toBeLessThan(
      result.content.indexOf("path: '**'"),
    );
  });

  it("is idempotent and preserves CRLF", () => {
    const source =
      "export const routes: Routes = [\r\n  {\r\n    path: '**',\r\n    redirectTo: 'unauthorized',\r\n  },\r\n];\r\n";
    const once = instrumentAngularRoutesSource(source);
    const twice = instrumentAngularRoutesSource(once.content);

    expect(once.changed).toBe(true);
    expect(once.content).toContain("\r\n  {\r\n    path: '4lothru',");
    expect(twice.changed).toBe(false);
    expect(twice.content).toBe(once.content);
  });

  it("supports an existing explicit /4lothru route", () => {
    const source =
      "export const routes: Routes = [{ path: '4lothru', pathMatch: 'full', children: [] }];\n";
    const result = instrumentAngularRoutesSource(source);

    expect(result.matched).toBe(true);
    expect(result.changed).toBe(false);
  });

  it("repairs legacy 4lothru routes that Angular rejects with NG04014", () => {
    const source = [
      "export const routes: Routes = [",
      "  {",
      "    path: '4lothru',",
      "    pathMatch: 'full',",
      "  },",
      "  { path: '**', redirectTo: 'unauthorized' },",
      "];",
      "",
    ].join("\n");
    const result = instrumentAngularRoutesSource(source);

    expect(result.matched).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.content).toContain(
      [
        "  {",
        "    path: '4lothru',",
        "    pathMatch: 'full',",
        "    children: [],",
        "  },",
      ].join("\n"),
    );
    expect(instrumentAngularRoutesSource(result.content).changed).toBe(false);
  });

  it("repairs inline legacy routes and preserves valid routes using loadComponent", () => {
    const broken = "export const routes: Routes = [{ path: '4lothru', pathMatch: 'full' }];\n";
    const repaired = instrumentAngularRoutesSource(broken);
    expect(repaired.content).toContain("{ path: '4lothru', pathMatch: 'full', children: [] }");

    const valid =
      "export const routes: Routes = [{ path: '4lothru', loadComponent: () => import('./home').then((m) => m.Home) }];\n";
    expect(instrumentAngularRoutesSource(valid).changed).toBe(false);
  });

  it("handles inline provideRouter arrays", () => {
    const source = "bootstrapApplication(App, { providers: [provideRouter([{ path: '**', redirectTo: '' }])] });\n";
    const result = instrumentAngularRoutesSource(source);

    expect(result.changed).toBe(true);
    expect(result.content).toContain("{ path: '4lothru', pathMatch: 'full', children: [] }");
  });
});

describe("instrumentAngularViewerRoute", () => {
  it("finds and updates routes under a custom Angular sourceRoot", () => {
    const directory = createProject(
      { dependencies: { "@angular/core": "^20.0.0" } },
      {
        "angular.json": JSON.stringify({
          projects: {
            app: {
              sourceRoot: "browz-app/src",
              architect: {
                build: { options: { browser: "browz-app/src/main.ts" } },
              },
            },
          },
        }),
        "browz-app/src/app/app.routes.ts": [
          "import { Routes } from '@angular/router';",
          "export const routes: Routes = [",
          "  { path: '**', redirectTo: 'unauthorized' },",
          "];",
          "",
        ].join("\n"),
      },
    );

    const results = instrumentAngularViewerRoute(directory);

    expect(results).toHaveLength(1);
    expect(results[0]?.changed).toBe(true);
    expect(readFileSync(path.join(directory, "browz-app/src/app/app.routes.ts"), "utf8")).toContain(
      "path: '4lothru'",
    );
  });
});

describe("instrumentFrameworkEntry", () => {
  it("instruments a React entry during install", async () => {
    const directory = createProject(
      { dependencies: { react: "^18.0.0", "react-dom": "^18.0.0" } },
      {
        "index.html": '<script type="module" src="/src/main.tsx"></script>',
        "src/main.tsx": [
          'import { createRoot } from "react-dom/client";',
          'import App from "./App";',
          "",
          'createRoot(document.getElementById("root")!).render(<App />);',
          "",
        ].join("\n"),
      },
    );

    await runInit({ cwd: directory, fromInstall: true });

    const content = readFileSync(path.join(directory, "src/main.tsx"), "utf8");
    expect(content).toContain('import { Trail } from "4lothru";');
    expect(content).toContain("void Trail.init();");
    expect(content.indexOf("void Trail.init();")).toBeLessThan(content.indexOf("createRoot("));
  });

  it("instruments an Angular entry before bootstrapApplication", () => {
    const directory = createProject(
      { dependencies: { "@angular/core": "^17.0.0" } },
      {
        "angular.json": JSON.stringify({
          projects: {
            app: {
              architect: {
                build: {
                  options: { browser: "src/main.ts" },
                },
              },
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
      },
    );

    const result = instrumentFrameworkEntry(directory);

    expect(result.changed).toBe(true);
    const content = readFileSync(path.join(directory, "src/main.ts"), "utf8");
    expect(content).toContain('import { Trail } from "4lothru";');
    expect(content.indexOf("void Trail.init();")).toBeLessThan(content.indexOf("bootstrapApplication(AppComponent)"));
  });
});
