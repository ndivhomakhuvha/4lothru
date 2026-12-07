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
  /** Postgres schema to use for every connection in this database handle. */
  schema?: string;
}

function quoteIdentifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) {
    throw new Error(`Invalid database schema name: ${value}`);
  }
  return `"${value}"`;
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

async function createPostgresDatabase(connectionString: string, schema?: string): Promise<Database> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  const searchPath = schema ? quoteIdentifier(schema) : null;

  const runner: QueryRunner = {
    query: async <T>(sql: string, params?: unknown[]) => {
      if (!searchPath) {
        const result = await pool.query(sql, params as unknown[]);
        return result.rows as T[];
      }

      const client = await pool.connect();
      try {
        await client.query(`SET search_path TO ${searchPath}`);
        const result = await client.query(sql, params as unknown[]);
        return result.rows as T[];
      } finally {
        client.release();
      }
    },
    exec: async (sql) => {
      if (!searchPath) {
        await pool.query(sql);
        return;
      }

      const client = await pool.connect();
      try {
        await client.query(`SET search_path TO ${searchPath}`);
        await client.query(sql);
      } finally {
        client.release();
      }
    },
  };

  return {
    ...databaseFromRunner(runner),
    transaction: async <T>(fn: (db: Database) => Promise<T>) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (searchPath) await client.query(`SET LOCAL search_path TO ${searchPath}`);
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

async function createPgliteDatabase(pathOrMemory: string | undefined, schema?: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (pathOrMemory && !pathOrMemory.includes("://")) {
    mkdirSync(path.dirname(pathOrMemory), { recursive: true });
  }
  const pglite = pathOrMemory ? new PGlite(pathOrMemory) : new PGlite();
  await pglite.waitReady;
  const searchPath = schema ? quoteIdentifier(schema) : null;
  if (searchPath) await pglite.exec(`CREATE SCHEMA IF NOT EXISTS ${searchPath}`);

  const runner: QueryRunner = {
    query: async <T>(sql: string, params?: unknown[]) => {
      if (searchPath) await pglite.exec(`SET search_path TO ${searchPath}`);
      const result = await pglite.query<T>(sql, params);
      return result.rows;
    },
    exec: async (sql) => {
      if (searchPath) await pglite.exec(`SET search_path TO ${searchPath}`);
      await pglite.exec(sql);
    },
  };

  return {
    ...databaseFromRunner(runner),
    transaction: async <T>(fn: (db: Database) => Promise<T>) => {
      let result!: T;
      await pglite.transaction(async (tx) => {
        if (searchPath) await tx.exec(`SET LOCAL search_path TO ${searchPath}`);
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
  if (databaseUrl) return createPostgresDatabase(databaseUrl, options.schema);

  if (options.memory !== true && process.env.NODE_ENV === "production") {
    throw new Error(
      "DATABASE_URL is required in production. 4lothru does not provide a shared database; " +
        "point the cloud API at your own PostgreSQL instance.",
    );
  }

  const pglitePath =
    options.memory === true
      ? undefined
      : options.pglitePath ?? process.env.PGLITE_DATA_DIR ?? ".data/cloud";

  return createPgliteDatabase(pglitePath, options.schema);
}

export async function migrate(db: Database, statements: string[]): Promise<void> {
  for (const statement of statements) {
    await db.exec(statement);
  }
}
