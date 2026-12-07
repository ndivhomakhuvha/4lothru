import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runLogin } from "./login.js";

const tempDirectories: string[] = [];

function createProject(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "trail-login-"));
  tempDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

describe("runLogin", () => {
  it("signs in, selects the workspace, and saves the key without exposing it", async () => {
    const directory = createProject();
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, init });
        if (url.endsWith("/api/auth/login")) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ "set-cookie": "4lothru_session=session-id; Path=/; HttpOnly" }),
            json: async () => ({ user: { email: "tester@example.com" } }),
          } as Response;
        }
        if (url.endsWith("/api/workspaces")) {
          return {
            ok: true,
            status: 200,
            json: async () => [{ id: "ws-1", name: "QA", slug: "qa", role: "owner" }],
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({ apiKey: "4l_test_key" }) } as Response;
      }),
    );

    const result = await runLogin({
      cwd: directory,
      apiUrl: "https://cloud.example.com",
      email: "tester@example.com",
      password: "secret",
    });

    expect(result.workspace).toMatchObject({ id: "ws-1", name: "QA" });
    expect(readFileSync(path.join(directory, ".env.local"), "utf8")).toContain("GUIDE_CLOUD_API_KEY=4l_test_key");
    expect(readFileSync(path.join(directory, ".env.local"), "utf8")).toContain(
      "GUIDE_CLOUD_API_URL=https://cloud.example.com",
    );
    expect(requests[1]!.init?.headers).toMatchObject({ cookie: "4lothru_session=session-id" });
  });

  it("reports a failed sign in", async () => {
    const directory = createProject();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: "Email or password is incorrect." }),
      }) as Response),
    );

    await expect(
      runLogin({
        cwd: directory,
        apiUrl: "https://cloud.example.com",
        email: "tester@example.com",
        password: "wrong",
      }),
    ).rejects.toThrow(/incorrect/);
  });
});
