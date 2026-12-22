import { afterEach, describe, expect, it } from "vitest";
import {
  evidenceRepoPath,
  guideRepoPath,
  removeGuideYaml,
  resetRepoFolderMemory,
  resolveRepoFolderHandles,
  resolveRepoReleasesHandle,
  writeEvidenceRunJson,
  writeGuideYaml,
  type DirectoryHandleLike,
  type FileHandleLike,
  type WritableFileLike,
} from "./viewer-files.js";

class FakeFile implements FileHandleLike {
  content = "";

  async createWritable(): Promise<WritableFileLike> {
    return {
      write: async (data: string) => {
        this.content += data;
      },
      close: async () => undefined,
    };
  }
}

class FakeDirectory implements DirectoryHandleLike {
  readonly directories = new Map<string, FakeDirectory>();
  readonly files = new Map<string, FakeFile>();

  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike> {
    const existing = this.directories.get(name);
    if (existing) return existing;
    if (!options?.create) throw new Error(`Directory ${name} not found`);
    const directory = new FakeDirectory(name);
    this.directories.set(name, directory);
    return directory;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike> {
    const existing = this.files.get(name);
    if (existing) return existing;
    if (!options?.create) throw new Error(`File ${name} not found`);
    const file = new FakeFile();
    this.files.set(name, file);
    return file;
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    if (this.files.delete(name)) return;
    const directory = this.directories.get(name);
    if (!directory) throw new Error(`Entry ${name} not found`);
    if (!options?.recursive && directory.directories.size + directory.files.size > 0) {
      throw new Error(`Directory ${name} is not empty`);
    }
    this.directories.delete(name);
  }
}

afterEach(() => {
  resetRepoFolderMemory();
});

describe("viewer repo folder handling", () => {
  it("writes YAML into guides/releases/<release>/<id>.yaml", async () => {
    const releases = new FakeDirectory("releases");

    const path = await writeGuideYaml(
      releases,
      { release: "2099.01.01", id: "LOCAL-1" },
      'id: "LOCAL-1"\n',
    );

    expect(path).toBe("guides/releases/2099.01.01/LOCAL-1.yaml");
    expect(releases.directories.get("2099.01.01")?.files.get("LOCAL-1.yaml")?.content).toBe(
      'id: "LOCAL-1"\n',
    );
    expect(guideRepoPath("2099.01.01", "LOCAL-1")).toBe("guides/releases/2099.01.01/LOCAL-1.yaml");

    await removeGuideYaml(releases, "2099.01.01", "LOCAL-1");
    expect(releases.directories.get("2099.01.01")?.files.has("LOCAL-1.yaml")).toBe(false);
  });

  it("writes evidence JSON under evidence/<release>/<guideId>/<runId>.json", async () => {
    const projectRoot = new FakeDirectory("browz");
    const handles = await resolveRepoFolderHandles(projectRoot);
    expect(handles.root).toBe(projectRoot);
    expect(handles.releases.name).toBe("releases");

    const run = {
      id: "run-1",
      release: "2099.01.01",
      guideId: "GUIDE-1",
      status: "passed",
      startedAt: "2099-01-01T00:00:00.000Z",
      steps: [],
    };
    const path = await writeEvidenceRunJson(handles.root!, run);
    expect(path).toBe(evidenceRepoPath(run));
    expect(path).toBe("evidence/2099.01.01/GUIDE-1/run-1.json");
    expect(
      projectRoot.directories
        .get("evidence")
        ?.directories.get("2099.01.01")
        ?.directories.get("GUIDE-1")
        ?.files.get("run-1.json")?.content,
    ).toContain('"id": "run-1"');
  });

  it("resolves a selected project root or guides folder to guides/releases", async () => {
    const projectRoot = new FakeDirectory("browz");
    const guides = await resolveRepoReleasesHandle(projectRoot);
    expect(guides.name).toBe("releases");
    expect(projectRoot.directories.get("guides")?.directories.has("releases")).toBe(true);

    const selectedGuides = new FakeDirectory("guides");
    const fromGuides = await resolveRepoReleasesHandle(selectedGuides);
    expect(fromGuides.name).toBe("releases");
    expect(selectedGuides.directories.has("releases")).toBe(true);

    const selectedReleases = new FakeDirectory("releases");
    expect(await resolveRepoReleasesHandle(selectedReleases)).toBe(selectedReleases);
  });
});
