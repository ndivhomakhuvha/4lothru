import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  detectFrameworkEntries,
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
