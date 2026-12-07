# 4lothru implementation handoff

Last updated: 2026-12-07

This document captures what has been built, how to run it, and what remains.
It is the starting point when continuing the project later.

---

## 1. Product direction

4lothru is moving from a local-first guide SDK to an **open-core + hosted
subscription** product:

- Free / OSS: SDK, CLI, YAML guides, local viewer, `validate`, `build`,
  `check`, `publish`, `init`.
- Hosted Team: shared guide library, run history, health, scheduled checks,
  invites, audit log.
- Hosted Enterprise: SSO, long retention, unlimited members/guides,
  self-hosting.

The guide viewer itself is not the moat. The moat is hosted guide storage,
workspace history, health monitoring, integrations, identity, and procurement
features.

---

## 2. What is implemented

### 2.1 Guide runtime and validation

- Input/select steps complete when the field contains any value its own
  constraints accept (`required`, `pattern`, `type`, `min`/`max`, custom
  validity).
- Optional `exactValue: true` on an input/select step restores exact matching
  for tests that need it.
- `autoAdvance` fires on the field's `change` event so a valid first keystroke
  does not skip the rest of a typed value.
- Guide lifecycle metadata:
  - `status: active | superseded | archived`
  - `supersededBy: { release, id }`
- `4lothru validate` prints warnings for steps whose only target strategy is a
  raw CSS selector.
- `4lothru validate --strict` turns those warnings into failures.
- `4lothru check` runs every guide against any environment in Chromium and
  exits non-zero on failure.
- Runs and step events are stored and exposed as guide health.

Key files:

```
packages/sdk/src/step-value.ts
packages/sdk/src/engine.ts
packages/guide-schema/src/steps.ts
packages/guide-schema/src/guide.ts
packages/guide-schema/src/catalog.ts
packages/cli/src/check.ts
packages/cli/src/validate.ts
```

### 2.2 CLI setup and publishing

- `4lothru init` interactive setup:
  - application name
  - base URL
  - guide catalog URL
  - nightly scan
  - GitHub issue reporting
  - `guides:check` script
  - Playwright dependency
- Writes `4lothru.config.json`.
- Generates `.github/workflows/guide-health.yml` when requested.
- Updates `package.json`.
- Postinstall hook offers setup in interactive terminals only; skips CI,
  transitive installs, existing configs, and the 4lothru development workspace.
- `4lothru check` reads `4lothru.config.json` and `GUIDE_*` environment
  variables.
- `4lothru publish` uploads resolved YAML guides into a workspace using
  `GUIDE_CLOUD_API_URL` and `GUIDE_CLOUD_API_KEY`.

Key files:

```
packages/cli/src/init.ts
packages/cli/src/check.ts
packages/cli/src/publish.ts
packages/4lothru/bin/postinstall.js
.github/workflows/guide-health.yml
```

### 2.3 Hosted cloud API

New app: `apps/cloud`.

Capabilities:

- Email/password accounts with scrypt hashing
- HTTP-only session cookies
- Workspaces and memberships
- Workspace API keys for server-side publishing and run ingestion
- Hosted guide storage
- Short-lived signed public guide links
- Workspace-scoped runs, step events, screenshots, and health
- Plan limits and retention windows
- Stripe Checkout, customer portal, and webhook handling
- Member invites with SMTP email delivery
- Generic OIDC SSO
- Audit log
- Per-guide visibility (`workspace` or `private`)
- In-browser JSON guide editor
- In-memory rate limiting
- Hourly expired-session and invite cleanup
- Postgres-compatible schema; PGlite embedded by default

Key files:

```
apps/cloud/src/server.ts        HTTP routes
apps/cloud/src/db.ts            PGlite/Postgres adapter
apps/cloud/src/schema.ts        SQL schema
apps/cloud/src/auth.ts          passwords, sessions, cookies
apps/cloud/src/workspaces.ts    workspaces, memberships, API keys
apps/cloud/src/guides.ts        hosted guides, visibility, signed links
apps/cloud/src/runs.ts          runs, events, health
apps/cloud/src/members.ts       invites, members, roles
apps/cloud/src/audit.ts         audit log
apps/cloud/src/billing.ts       Stripe + plan usage
apps/cloud/src/plans.ts         plan limits
apps/cloud/src/mail.ts          SMTP invites
apps/cloud/src/sso.ts           OIDC flow
apps/cloud/src/rate-limit.ts    fixed-window limiter
apps/cloud/src/maintenance.ts   session/invite cleanup
apps/cloud/src/server.test.ts   API integration tests
apps/cloud/src/sso.integration.test.ts
```

### 2.4 Viewer cloud mode

When `VITE_CLOUD_MODE=true`:

- Login and signup screen
- Optional OIDC SSO button
- Workspace switcher
- Cloud catalog and cloud guide loading
- Signed hosted guide links passed to the app under test
- Run history and health from the workspace API
- Billing page with plans, usage, checkout, and portal
- Members page with invites and removals
- Audit log page for owners/admins
- JSON guide editor at `/editor`

Key files:

```
apps/viewer/src/cloud.ts
apps/viewer/src/CloudShell.tsx
apps/viewer/src/pages/AuthPage.tsx
apps/viewer/src/pages/BillingPage.tsx
apps/viewer/src/pages/MembersPage.tsx
apps/viewer/src/pages/AuditPage.tsx
apps/viewer/src/pages/InvitePage.tsx
apps/viewer/src/pages/EditorPage.tsx
```

### 2.5 SDK hosted-run support

`Trail.init()` now reads:

```text
?api=<api-base>&key=<workspace-key>&viewer=<viewer-origin>&guide=<hosted-guide-url>
```

`RunReporter` sends `x-4lothru-key` on run creation and event ingestion.

Key files:

```
packages/sdk/src/index.ts
packages/sdk/src/run-reporter.ts
```

---

## 3. Data model

Tables created by `apps/cloud/src/schema.ts`:

```
users
sessions
workspaces
memberships
api_keys
runs
run_steps
guides
invites
audit_logs
```

Important fields:

- `workspaces`: plan, subscription status, Stripe customer/subscription IDs,
  current period end.
- `guides`: workspace scoped, full guide JSON in `data`, lifecycle status,
  `created_by`, `visibility`.
- `runs`: workspace scoped, guide/release, status, timestamps.
- `run_steps`: step status, detail, screenshot.
- `invites`: email, role, token, expiry, accepted timestamp.
- `audit_logs`: action, target, detail, actor, timestamp.

All run, guide, invite, and audit queries are scoped by `workspace_id`.

---

## 4. Plans

| Plan | Members | Hosted guides | History | Scheduled checks |
|---|---|---|---|---|
| Free | 1 | 3 | 7 days | No |
| Team | 25 | 100 | 90 days | Yes |
| Enterprise | Unlimited | Unlimited | 365 days | Yes |

Paid features apply while the Stripe subscription is `active` or `trialing`.
Expired subscriptions fall back to free limits without deleting data.

---

## 5. API surface

Authentication:

```text
POST /api/auth/signup
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me
GET  /api/auth/sso/status
GET  /api/auth/sso/start
GET  /api/auth/sso/callback
```

Workspaces and members:

```text
GET    /api/workspaces
POST   /api/workspaces
GET    /api/workspaces/:id/key
GET    /api/workspaces/:id/members
POST   /api/workspaces/:id/invites
DELETE /api/workspaces/:id/members/:userId
GET    /api/workspaces/:id/audit
POST   /api/invites/:token/accept
```

Guides:

```text
GET    /api/guides
GET    /api/guides/:release/:guideId
PUT    /api/guides/:release/:guideId      # session or x-4lothru-key
DELETE /api/guides/:release/:guideId      # session or x-4lothru-key
POST   /api/guides/:release/:guideId/share
GET    /api/public/guides/:token
```

Billing:

```text
GET  /api/billing
POST /api/billing/checkout
POST /api/billing/portal
POST /api/billing/webhook
```

Runs:

```text
POST   /api/runs                       # x-4lothru-key
POST   /api/runs/:id/events            # x-4lothru-key
GET    /api/runs/:id
DELETE /api/runs/:id
GET    /api/guides/:release/:guideId/runs
GET    /api/guides/health
```

Management endpoints use the session cookie plus `X-Workspace-Id`. Run
ingestion and CLI guide publishing use the workspace API key.

---

## 6. Running locally

```bash
pnpm install
pnpm cloud:dev
```

Starts:

- cloud API: `http://localhost:8788`
- hosted viewer: `http://localhost:5173`
- demo app: `http://localhost:3001`

Publish a guide after creating a workspace:

```bash
GUIDE_CLOUD_API_URL=http://localhost:8788 \
GUIDE_CLOUD_API_KEY=4l_... \
pnpm guides:publish --application demo-bank --release 2026.08.26
```

Local-safe commands:

```bash
pnpm test
pnpm typecheck
pnpm test:e2e
pnpm guides:validate
pnpm guides:validate:strict
pnpm guides:build
pnpm guides:check --base-url http://localhost:3001 --application demo-bank
```

---

## 7. Configuration

The local `.env` file is `apps/cloud/.env` and is gitignored. Use
`apps/cloud/.env.example` as the template. **Never commit SMTP passwords,
Stripe keys, OIDC secrets, or `GUIDE_TOKEN_SECRET`.**

Main variables:

```bash
CLOUD_PORT=8788
CLOUD_HOST=0.0.0.0
VIEWER_ORIGIN=http://localhost:5173
PUBLIC_API_URL=http://localhost:8788
GUIDE_TOKEN_SECRET=<random-secret>

# DATABASE_URL=postgres://...
# PGSSL=true
PGLITE_DATA_DIR=.data/cloud

# SMTP
MAIL_HOST=smtp.gmail.com
MAIL_PORT=465
MAIL_USERNAME=<address>
MAIL_PASSWORD=<app-password>
MAIL_FROM=<address>

# OIDC SSO
OIDC_ISSUER=https://accounts.google.com
OIDC_CLIENT_ID=
OIDC_CLIENT_SECRET=
OIDC_REDIRECT_URI=http://localhost:5173/api/auth/sso/callback
OIDC_NAME=Google

# Stripe
STRIPE_SECRET_KEY=
STRIPE_PRICE_TEAM=
STRIPE_PRICE_ENTERPRISE=
STRIPE_WEBHOOK_SECRET=
```

OIDC is provider-agnostic. Google, Microsoft Entra, Okta, Auth0, and Keycloak
use the same implementation.

SSO is disabled until all `OIDC_*` values are present. The viewer reads
`/api/auth/sso/status` and shows the button only when configured.

---

## 8. Security and operational notes

- Passwords use scrypt; sessions are opaque HTTP-only cookies.
- Session cookies are `SameSite=Lax`; set `NODE_ENV=production` for `Secure`.
- Stripe webhooks verify signatures.
- Public guide links are HMAC-signed and expire.
- Run ingestion is workspace-scoped by API key.
- Cross-workspace run access is covered by tests.
- Rate limiting is in-memory and suitable for one instance. Use Redis for
  multiple instances.
- Session and invite cleanup runs hourly.
- API keys are stored as-is. Rotation/revocation is not built yet.
- Invite email is sent through SMTP; no email verification or password reset.

---

## 9. Tests and verification

Latest verification before handoff:

- `pnpm test` — 150 tests passed
- `pnpm typecheck` — passed
- Playwright suite — 31 tests passed
- Cloud integration tests run against in-memory PGlite
- OIDC callback tested against a mock provider
- SMTP connection verified and a test invite delivered
- Manual hosted flow verified: signup, publish, signed guide load, completed
  run, passing health

---

## 10. Remaining work

### High priority

1. **Deployment**
   - Follow `docs/self-hosting.md`.
   - Provision the team's own Postgres.
   - Set `NODE_ENV=production`, `DATABASE_URL`, `GUIDE_TOKEN_SECRET`,
     `PUBLIC_API_URL`, `VIEWER_ORIGIN`.
   - Put the viewer behind a reverse proxy that forwards `/api` to the cloud
     API, or set explicit API URLs.
   - Configure SMTP, OIDC, and Stripe.

2. **Per-user guide grants**
   - Current permissions are workspace-level roles plus guide
     `visibility`/`created_by`.
   - Add `guide_permissions` if specific users need access to specific guides.

3. **API key lifecycle**
   - Rotate, revoke, label, and scope keys.
   - Consider separate read/write keys.

4. **Email lifecycle**
   - Email verification
   - Password reset
   - Invite resend and cancellation
   - Bounce handling

5. **SSO hardening**
   - Persist a nonce/state table or signed cookie is already implemented;
     consider replay protection across instances.
   - Group/role mapping from OIDC claims.
   - Per-workspace SSO instead of a deployment-wide provider.

6. **Billing hardening**
   - Stripe price IDs for Enterprise if self-serve is desired.
   - Seat-based billing and proration.
   - Dunning flow and plan-change handling.
   - Invoice/PO support for enterprise procurement.

### Medium priority

7. **SCIM provisioning**
8. **Audit export and retention controls**
9. **Scheduled checks as a hosted service**
   - Today the nightly workflow runs in the customer repo.
   - Hosted scheduling needs a worker and per-workspace targets.
10. **Slack/Teams/Jira integrations**
11. **YAML editor** (current editor accepts JSON)
12. **Redis-backed rate limiting** for multi-instance deployments
13. **Screenshot storage** currently lives in Postgres as data URLs. Move to
    object storage for production.

### Product/ops

14. Pricing validation with real teams
15. Terms, privacy policy, DPA, security questionnaire answers
16. Backup/restore and retention jobs for Postgres
17. Observability: request logs, error tracking, health metrics
18. Migration tooling beyond startup schema application

---

## 11. Important decisions

- **Control plane / data plane split**: the control DB holds users, teams,
  memberships, keys, billing, audit metadata, and encrypted workspace DB
  connection strings. Guides, runs, steps, screenshots, and health live in each
  workspace's own Postgres schema (`_4lothru_<workspace-id>`). Production
  refuses to start without a control `DATABASE_URL`; workspace data requires a
  connected workspace DB.
- **PGlite for local development**, Postgres for production. They share the
  same SQL schema; PGlite is development-only.
- **Generic OIDC**, not a single vendor.
- **Signed public guide URLs** instead of exposing a public workspace endpoint
  or passing large guide JSON through query strings.
- **Workspace API keys** for run ingestion and CLI publishing; session cookies
  for management.
- **Open-core**: SDK/CLI/local viewer stay free; hosted services carry the
  subscription.

---

## 12. Gotchas

- The viewer must proxy `/api` to the cloud API, or `PUBLIC_API_URL` and the
  SDK API URL must point at the cloud origin.
- `GUIDE_TOKEN_SECRET` must be stable across restarts; otherwise shared guide
  links stop working.
- `STRIPE_WEBHOOK_SECRET` is required for plan changes to apply.
- `DATABASE_URL` is mandatory in production; the server refuses to start without
  it so customer data never falls back to local disk.
- PGlite is single-instance and development-only; do not run multiple cloud
  processes against the same data directory.
- `.env` is not committed. Recreate it from `.env.example` when moving
  machines.
- Rotate any SMTP/OIDC/Stripe secret that was shared in chat or logs.
