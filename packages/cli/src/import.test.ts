import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { importGuideFile } from "./import.js";

const tempDirectories: string[] = [];

function createWorkspace(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "trail-import-"));
  tempDirectories.push(directory);
  return directory;
}

const recordedYaml = `
id: PAY-7777
title: Recorded payment flow
application: demo-bank
release: 2026.08.26
feature: Payments
ticket:
  id: PAY-7777
  url: https://jira.example.com/browse/PAY-7777
start:
  url: http://localhost:3001/payments/new
steps:
  - id: amount
    action: input
    target:
      label: Amount
      fingerprint:
        tag: input
    value: "1000"
    instruction: Enter 1000.
`;

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("importGuideFile", () => {
  it("imports a recorded YAML guide into guides/releases/<release>/<id>.yaml", () => {
    const directory = createWorkspace();
    const source = path.join(directory, "recorded.yaml");
    writeFileSync(source, recordedYaml);

    const imported = importGuideFile({ cwd: directory, file: source });

    expect(imported.guide.id).toBe("PAY-7777");
    expect(imported.filePath).toBe(
      path.join(directory, "guides", "releases", "2026.08.26", "PAY-7777.yaml"),
    );
    expect(existsSync(imported.filePath)).toBe(true);
    expect(readFileSync(imported.filePath, "utf8")).toContain("feature: Payments");
  });

  it("refuses to overwrite without force and rejects invalid guides", () => {
    const directory = createWorkspace();
    const source = path.join(directory, "recorded.yaml");
    writeFileSync(source, recordedYaml);
    importGuideFile({ cwd: directory, file: source });

    expect(() => importGuideFile({ cwd: directory, file: source })).toThrow(/already exists/);
    expect(() => importGuideFile({ cwd: directory, file: source, force: true })).not.toThrow();

    const invalid = path.join(directory, "invalid.yaml");
    writeFileSync(invalid, "id: BROKEN\n");
    expect(() => importGuideFile({ cwd: directory, file: invalid })).toThrow(/Invalid guide file/);
  });
});
