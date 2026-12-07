/**
 * Postgres-compatible schema. PGlite runs this embedded for local development
 * and tests; a real Postgres instance uses the same SQL via DATABASE_URL.
 *
 * The control-plane tables live in the 4lothru database. Customer workspaces
 * can connect their own database; the data-plane tables are created there in a
 * dedicated schema and never contain account, billing, or session data.
 */
const CONTROL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  subscription_status TEXT NOT NULL DEFAULT 'inactive',
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  current_period_end TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspaces_stripe_customer_idx ON workspaces (stripe_customer_id);

CREATE TABLE IF NOT EXISTS memberships (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, workspace_id)
);
CREATE INDEX IF NOT EXISTS memberships_workspace_idx ON memberships (workspace_id);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'default',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_keys_workspace_idx ON api_keys (workspace_id);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invites_workspace_idx ON invites (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invites_token_idx ON invites (token);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_workspace_idx ON audit_logs (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_databases (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  database_url_encrypted TEXT NOT NULL,
  schema_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  last_checked_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

function dataSchemaSql(includeWorkspaceReference: boolean): string {
  const workspaceReference = includeWorkspaceReference
    ? "REFERENCES workspaces(id) ON DELETE CASCADE"
    : "";

  return `
CREATE TABLE IF NOT EXISTS guides (
  workspace_id TEXT NOT NULL ${workspaceReference},
  id TEXT NOT NULL,
  release TEXT NOT NULL,
  title TEXT NOT NULL,
  application TEXT NOT NULL,
  data JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  superseded_by JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT,
  visibility TEXT NOT NULL DEFAULT 'workspace',
  PRIMARY KEY (workspace_id, release, id)
);
CREATE INDEX IF NOT EXISTS guides_workspace_idx ON guides (workspace_id, release, id);
ALTER TABLE guides ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE guides ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'workspace';

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL ${workspaceReference},
  guide_id TEXT NOT NULL,
  release TEXT NOT NULL,
  recording_enabled BOOLEAN NOT NULL DEFAULT false,
  total_steps INTEGER NOT NULL DEFAULT 0,
  url TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  completion_event TEXT
);
CREATE INDEX IF NOT EXISTS runs_workspace_started_idx ON runs (workspace_id, started_at DESC);
CREATE INDEX IF NOT EXISTS runs_guide_idx ON runs (workspace_id, release, guide_id, started_at DESC);

CREATE TABLE IF NOT EXISTS run_steps (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL,
  step_index INTEGER NOT NULL,
  status TEXT NOT NULL,
  detail TEXT,
  screenshot TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS run_steps_run_idx ON run_steps (run_id, step_index, created_at);
`;
}

/**
 * Control DB schema. It includes the data tables for local development and
 * tests; production workspaces use their own database once connected.
 */
export const SCHEMA_SQL = `${CONTROL_SCHEMA_SQL}\n${dataSchemaSql(true)}`;

/** Schema applied to a customer's database in a workspace-specific schema. */
export const DATA_SCHEMA_SQL = dataSchemaSql(false);

export const SCHEMA_STATEMENTS = SCHEMA_SQL.split(";")
  .map((statement) => statement.trim())
  .filter(Boolean);

export const DATA_SCHEMA_STATEMENTS = DATA_SCHEMA_SQL.split(";")
  .map((statement) => statement.trim())
  .filter(Boolean);
