import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, migrate } from "./db.js";
import { DATA_SCHEMA_STATEMENTS } from "./schema.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createDatabase", () => {
  it("requires an explicit database URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGLITE_DATA_DIR", "");

    await expect(createDatabase()).rejects.toThrow(/DATABASE_URL is required in production/);
  });

  it("scopes tenant tables to a schema", async () => {
    const tenant = await createDatabase({ memory: true, schema: "_4lothru_test" });
    try {
      await migrate(tenant, DATA_SCHEMA_STATEMENTS);
      await tenant.query(
        `INSERT INTO guides (workspace_id, id, release, title, application, data)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        ["ws-1", "GUIDE-1", "2026.08.26", "Guide", "demo", JSON.stringify({ id: "GUIDE-1" })],
      );
      const [row] = await tenant.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM guides");
      expect(row?.count).toBe("1");
    } finally {
      await tenant.close();
    }
  });
});
