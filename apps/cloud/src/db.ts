import { mkdirSync } from "node:fs";
import path from "node:path";

export interface Database {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (db: Database) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  databaseUrl?: string;
  pglitePath?: string;
  memory?: boolean;
}

interface QueryRunner {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
}

function databaseFromRunner(runner: QueryRunner): Database {
  return {
    query: runner.query,
    exec: runner.exec,
    transaction: async <T>(fn: (db: Database) => Promise<T>) => fn(databaseFromRunner(runner)),
    close: async () => undefined,
  };
}

async function createPostgresDatabase(connectionString: string): Promise<Database> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
  });

  const runner: QueryRunner = {
    query: async <T>(sql: string, params?: unknown[]) => {
      const result = await pool.query(sql, params as unknown[]);
      return result.rows as T[];
    },
    exec: async (sql) => {
      await pool.query(sql);
    },
  };

  return {
    ...databaseFromRunner(runner),
    transaction: async <T>(fn: (db: Database) => Promise<T>) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const clientRunner: QueryRunner = {
          query: async <R>(sql: string, params?: unknown[]) => {
            const result = await client.query(sql, params as unknown[]);
            return result.rows as R[];
          },
          exec: async (sql) => {
            await client.query(sql);
          },
        };
        const result = await fn(databaseFromRunner(clientRunner));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: async () => {
      await pool.end();
    },
  };
}

async function createPgliteDatabase(pathOrMemory: string | undefined): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (pathOrMemory && !pathOrMemory.includes("://")) {
    mkdirSync(path.dirname(pathOrMemory), { recursive: true });
  }
  const pglite = pathOrMemory ? new PGlite(pathOrMemory) : new PGlite();
  await pglite.waitReady;

  const runner: QueryRunner = {
    query: async <T>(sql: string, params?: unknown[]) => {
      const result = await pglite.query<T>(sql, params);
      return result.rows;
    },
    exec: async (sql) => {
      await pglite.exec(sql);
    },
  };

  return {
    ...databaseFromRunner(runner),
    transaction: async <T>(fn: (db: Database) => Promise<T>) => {
      let result!: T;
      await pglite.transaction(async (tx) => {
        const txRunner: QueryRunner = {
          query: async <R>(sql: string, params?: unknown[]) => {
            const response = await tx.query<R>(sql, params);
            return response.rows;
          },
          exec: async (sql) => {
            await tx.exec(sql);
          },
        };
        result = await fn(databaseFromRunner(txRunner));
      });
      return result;
    },
    close: async () => {
      await pglite.close();
    },
  };
}

export async function createDatabase(options: DatabaseOptions = {}): Promise<Database> {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  if (databaseUrl) return createPostgresDatabase(databaseUrl);

  const pglitePath =
    options.memory === true
      ? undefined
      : options.pglitePath ?? process.env.PGLITE_DATA_DIR ?? ".data/cloud";

  return createPgliteDatabase(pglitePath);
}

export async function migrate(db: Database, statements: string[]): Promise<void> {
  for (const statement of statements) {
    await db.exec(statement);
  }
}
