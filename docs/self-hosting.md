# Self-host 4lothru

4lothru separates the control plane from test data:

- The **control database** holds accounts, sessions, teams, workspaces,
  memberships, invites, API keys, billing, audit metadata, and encrypted
  workspace database connection strings.
- The **workspace database** holds guides, runs, run steps, screenshots, and
  health. Each workspace can connect its own PostgreSQL database from
  **Settings**. The API creates a dedicated `_4lothru_<workspace-id>` schema,
  copies any existing workspace data into it, and removes the control-plane
  copy.

A fully self-hosted team can use one Postgres database for both planes by
setting `DATABASE_URL` and leaving workspace databases unconnected. There is no
telemetry.

The stack is:

```text
Browser
  │
  ├── https://guides.example.com        viewer (static build)
  │        └── /api/*                   reverse proxy to the cloud API
  │
  └── cloud API :8788 ──────────────────► control PostgreSQL
                                             │
                                             └── encrypted workspace config
                                                   │
                                                   ▼
                                             customer PostgreSQL
                                             (guides, runs, screenshots)
```

## 1. Provision PostgreSQL

Create a database with any provider (Neon, RDS, Supabase, Azure Database, or a
Postgres server you run). Copy the connection string. The schema is applied
automatically on startup.

## 2. Configure the cloud API

Create `apps/cloud/.env` from `apps/cloud/.env.example` and set at least:

```bash
NODE_ENV=production
DATABASE_URL=postgres://user:password@host:5432/4lothru
PGSSL=true
CLOUD_PORT=8788
CLOUD_HOST=127.0.0.1
PUBLIC_API_URL=https://guides.example.com
VIEWER_ORIGIN=https://guides.example.com
GUIDE_TOKEN_SECRET=<long-random-value>
WORKSPACE_DB_SECRET=<another-long-random-value>
```

`DATABASE_URL` is required in production. If it is missing, the server refuses
to start instead of writing to a local PGlite directory. Keep
`GUIDE_TOKEN_SECRET` and `WORKSPACE_DB_SECRET` stable across restarts:
`GUIDE_TOKEN_SECRET` protects shared guide links, and `WORKSPACE_DB_SECRET`
decrypts stored workspace database credentials.

Optional integrations are configured by the deploying team and are contacted
only when enabled:

- `MAIL_*` for invite emails
- `OIDC_*` for SSO
- `STRIPE_*` for billing

## 3. Build and serve the viewer

```bash
pnpm install --frozen-lockfile
pnpm --filter @4lothru/viewer build
```

Serve `apps/viewer/dist` as a single-page app and proxy `/api/*` to the cloud
API. A Caddy example:

```caddyfile
guides.example.com {
  handle /api/* {
    reverse_proxy 127.0.0.1:8788
  }

  handle {
    root * /srv/4lothru/apps/viewer/dist
    try_files {path} /index.html
    file_server
  }
}
```

Nginx or any other reverse proxy works the same way: fall back to `index.html`
for client routes and forward `/api` to the API process.

## 4. Start the cloud API

```bash
pnpm --filter @4lothru/cloud start
```

Run it under a process manager (systemd, Docker, Fly, Railway, etc.) so it
restarts on failure. Do not run multiple API processes against PGlite; use
Postgres for anything beyond local development.

## 5. Create the first workspace

Open `https://guides.example.com`, create the first account, and invite the
team from **Members**. Owners and admins can fetch the workspace API key from
**Settings** for CLI/CI publishing.

## 6. Connect the workspace database

In **Settings → Workspace database**, paste the PostgreSQL connection string the
team wants to use for guides and runs and click **Connect database**. The API:

1. Tests the connection.
2. Creates a `_4lothru_<workspace-id>` schema.
3. Copies any existing guides and runs into that schema.
4. Removes the copied rows from the control database.
5. Stores the connection string encrypted with `WORKSPACE_DB_SECRET`.

The database user needs permission to create a schema and tables. If a workspace
has no database configured, local development falls back to the control
database; production rejects guide/run requests until a database is connected.

## Operations

- **Backups** — back up the control database and every connected workspace
  database.
- **Retention** — the cloud app deletes expired sessions/invites hourly and
  applies plan-based run retention. Adjust the plans if needed.
- **Data deletion** — deleting a workspace database removes that workspace's
  guides and runs. Deleting the control database removes accounts, teams, and
  metadata.
- **Upgrades** — deploy the new build, then restart the API. Schema statements
  are applied on startup.
