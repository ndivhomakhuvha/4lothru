# 4lothru cloud API

Multi-tenant API for the hosted 4lothru product. It adds accounts, workspaces,
hosted guide storage, workspace-scoped run history, guide health, API keys,
member invites, audit logs, plan limits, and Stripe subscriptions on top of the
local-first SDK and viewer.

For the full implementation status and continuation checklist, see
[`docs/handoff.md`](../../docs/handoff.md).

## Run locally

```bash
pnpm cloud:dev
```

This starts the API on `http://localhost:8788`, the viewer in cloud mode on
`http://localhost:5173`, and the demo application on `http://localhost:3001`.
Open the viewer, create a workspace, and sign in.

The API uses an embedded Postgres (PGlite) under `.data/cloud` by default, so no
database server is required for local development.

## Data ownership

The cloud app separates two planes:

- **Control plane** (`DATABASE_URL`): accounts, sessions, teams, workspaces,
  memberships, invites, API keys, billing, audit metadata, and an encrypted
  connection string per workspace. It does not store guide content, runs, run
  steps, screenshots, or health data.
- **Data plane** (the workspace's own PostgreSQL): guides, runs, run steps,
  screenshots, and health. An owner connects it in **Settings**; the API creates
  a dedicated `_4lothru_<workspace-id>` schema, copies any existing workspace
  data into it, then removes the control-plane copy. Connection strings are
  encrypted with `WORKSPACE_DB_SECRET` and never returned by the API.

A self-hosted deployment can use one Postgres database for both planes by
setting `DATABASE_URL` and leaving workspace databases unconnected. A hosted
control plane can keep only account/team metadata while every workspace sends
its test data to its own database. The app has no telemetry, and external
services (SMTP, OIDC, Stripe) are only contacted when configured.

Local development uses an embedded PGlite database under `.data/cloud`, which is
gitignored. It is never used in production. See
[`docs/self-hosting.md`](../../docs/self-hosting.md) for a full deployment guide.

## Production database

`DATABASE_URL` is required in production for the control plane. Set it to the
control database connection string. The schema uses standard Postgres types and
is applied automatically on startup.

```bash
NODE_ENV=production \
DATABASE_URL=postgres://user:pass@host:5432/4lothru \
pnpm --filter @4lothru/cloud start
```

If `NODE_ENV=production` is set without `DATABASE_URL`, the server refuses to
start rather than writing data to a local disk. Set `PGSSL=true` if your
provider requires TLS. Backups, retention, and deletion are the deploying
team's responsibility.

## Environment

Copy `apps/cloud/.env.example` to `apps/cloud/.env` and fill in values. `.env`
is gitignored; never commit SMTP passwords, Stripe keys, or OIDC secrets.

| Variable | Purpose |
|---|---|
| `CLOUD_PORT` | API port, default `8788` |
| `CLOUD_HOST` | API bind address, default `0.0.0.0` |
| `VIEWER_ORIGIN` | Allowed browser origin, default `http://localhost:5173` |
| `DATABASE_URL` | Required in production; the team's own Postgres connection string |
| `PGLITE_DATA_DIR` | Local-development-only embedded Postgres directory, default `.data/cloud` |
| `STRIPE_SECRET_KEY` | Enables checkout and the customer portal |
| `STRIPE_PRICE_TEAM` | Stripe price ID for the Team plan |
| `STRIPE_PRICE_ENTERPRISE` | Optional Stripe price ID for Enterprise |
| `STRIPE_WEBHOOK_SECRET` | Verifies `POST /api/billing/webhook` |
| `GUIDE_TOKEN_SECRET` | Signs short-lived public guide links |
| `WORKSPACE_DB_SECRET` | Encrypts workspace database connection strings |
| `PUBLIC_API_URL` | Public API origin used in shared guide links |
| `MAIL_HOST`, `MAIL_PORT` | SMTP server for invite emails |
| `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM` | SMTP credentials and sender |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Enables OIDC SSO |
| `OIDC_REDIRECT_URI` | OIDC callback URL, normally `<viewer>/api/auth/sso/callback` |
| `OIDC_NAME`, `OIDC_SCOPES` | SSO button label and scopes |
| `PGSSL` | Set to `true` to enable TLS for Postgres |

## Plans

| Plan | Members | Hosted guides | Run history | Scheduled checks |
|---|---|---|---|---|
| Free | 1 | 3 | 7 days | No |
| Team | 25 | 100 | 90 days | Yes |
| Enterprise | Unlimited | Unlimited | 365 days | Yes |

Paid features apply while the Stripe subscription is `active` or `trialing`.
Expired or failed subscriptions keep their data but fall back to free limits.

## API surface

Authentication uses an HTTP-only session cookie.

```
POST /api/auth/signup
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me

GET  /api/workspaces
POST /api/workspaces
GET  /api/workspaces/:id/key
GET  /api/workspaces/:id/database        # status, never returns the URL
POST /api/workspaces/:id/database/test   # test a connection string
PUT  /api/workspaces/:id/database        # connect and migrate the workspace DB
GET  /api/workspaces/:id/members
POST /api/workspaces/:id/invites
DELETE /api/workspaces/:id/members/:userId
GET  /api/workspaces/:id/audit
POST /api/invites/:token/accept

GET  /api/guides
GET  /api/guides/:release/:guideId
PUT  /api/guides/:release/:guideId       # session or x-4lothru-key
DELETE /api/guides/:release/:guideId     # session or x-4lothru-key
POST /api/guides/:release/:guideId/share
GET  /api/public/guides/:token

GET  /api/billing
POST /api/billing/checkout
POST /api/billing/portal
POST /api/billing/webhook

POST /api/runs                         # x-4lothru-key
POST /api/runs/:id/events              # x-4lothru-key
GET  /api/runs/:id
DELETE /api/runs/:id
GET  /api/guides/:release/:guideId/runs
GET  /api/guides/health
```

Management endpoints require a session. Send `X-Workspace-Id` to choose a
workspace; otherwise the user's first workspace is used. Run ingestion uses the
workspace API key instead of a session so the SDK can report from the
application under test.

## Publishing guides

Build or validate the guides, then push the resolved guides into a workspace:

```bash
GUIDE_CLOUD_API_URL=https://guides.example.com \
GUIDE_CLOUD_API_KEY=4l_... \
pnpm guides:publish --application demo-bank --release 2026.08.26
```

The API key is available in the viewer under the workspace key endpoint. The
viewer's **Start Test** button creates a short-lived signed guide URL, so the
application under test can fetch the hosted guide without a workspace session.

## Invite email

Set `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, and `MAIL_FROM`
to send invite emails. Gmail works with an app password:

```bash
MAIL_HOST=smtp.gmail.com
MAIL_PORT=465
MAIL_USERNAME=you@example.com
MAIL_PASSWORD=app-password
MAIL_FROM=you@example.com
```

When SMTP is not configured, the API logs the invite link instead of failing.

## SSO (OIDC)

SSO uses generic OpenID Connect, so it works with Google Workspace, Microsoft
Entra ID, Okta, Auth0, Keycloak, and similar providers.

```bash
OIDC_ISSUER=https://accounts.google.com
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
OIDC_REDIRECT_URI=http://localhost:5173/api/auth/sso/callback
OIDC_NAME=Google
```

The viewer shows a **Continue with Google** button when `GET
/api/auth/sso/status` reports `configured: true`. The callback creates the
account and a starter workspace on first sign-in. Keep the redirect URI on the
same origin as the viewer so the state cookie is available.

## Guide editing and visibility

The viewer exposes an in-browser guide editor at `/editor` that accepts JSON or
YAML (including YAML downloaded by the SDK recorder). Guides can be `workspace`
visible or `private`; private guides are hidden from regular members and only
editable by their creator or workspace admins.

## Rate limiting and cleanup

Authentication and run-ingestion endpoints use an in-memory fixed-window rate
limiter. Expired sessions and invites are cleaned up hourly. For multi-instance
deployments, back the limiter with Redis and run cleanup as a scheduled job.

## Stripe setup

1. Create two recurring prices in Stripe: Team and optional Enterprise.
2. Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_TEAM`, and `STRIPE_WEBHOOK_SECRET`.
3. Point a Stripe webhook at `/api/billing/webhook` for
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, and `customer.subscription.deleted`.

Without Stripe configuration the billing page still shows plans and usage, but
checkout returns `503`.

## Tests

```bash
pnpm test -- apps/cloud
```

The suite runs against an in-memory PGlite database and starts the real HTTP
server on an ephemeral port.

## Not built yet

SCIM provisioning, email verification/password reset, per-user guide grants,
and a form-based guide builder are not implemented. The editor accepts JSON and
YAML.
