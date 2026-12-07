# 4lothru

Interactive manual-testing guides for the features you build. The current MVP
uses Git + YAML as its source of truth, with local-first browser recording;
database persistence, backend services, and authentication are not included.

## What is 4lothru?

When you ship a feature, testers need to know how to test it. Today that usually means a wiki page, a Jira comment, or a Slack message that goes stale the moment the UI changes.

4lothru lets you describe how to test a feature once, as a YAML file committed alongside your code. Testers open a URL, click **Start Test**, and get an interactive, step-by-step guide rendered *inside the application itself* — highlighting the exact element to interact with at every step.

```
Developer builds feature
        ↓
Developer writes guides/releases/<release>/<TICKET>.yaml
        ↓
4lothru validate
        ↓
Commit → PR → Merge → CI builds guides → Deploy
        ↓
Copy the guide URL into the release notes
        ↓
Tester opens the URL, clicks Start Test
        ↓
The application opens with the guide running inside it
```

There is no database and no backend service for guide storage. Guides are YAML files in this repo; releases are just directories.

## Quick start

```bash
pnpm install
pnpm dev
```

This starts:

- the **viewer** at http://localhost:5173
- the **demo application** (a small demo bank) at http://localhost:3001
- the **Angular compatibility fixture** at http://localhost:3002
- the **run API** at http://localhost:8787

In development, the viewer's Vite plugin reads and validates YAML guides directly, so
you do not need to run `4lothru build` first. `pnpm dev` also starts the Angular
compatibility fixture at http://localhost:3002.

Open the viewer and select a release, then choose a guide:

```
http://localhost:5173/
```

Click a release, select a guide, then click **Start Test** — the demo app opens
with the guide running inside it.

## Adopt 4lothru

**Manual testers** — no CLI or Git required:

1. An owner connects the workspace's PostgreSQL database once in **Settings**.
   After that, test data lives in the team's database, not the control plane.
2. Open the team's cloud viewer and sign in, or accept a workspace invite.
3. Open a release and choose **New guide** (or `/editor`).
4. Paste JSON/YAML — including YAML downloaded by the SDK recorder — and save.
5. Click **Start Test** and work through the steps inside the application.

**Automation testers** — keep guides as code and publish from CI:

```bash
npm install 4lothru
npx 4lothru login --api-url https://guides.example.com
npx 4lothru init --cloud
npx 4lothru publish
```

`login` stores the workspace key in `.env.local`, `init --cloud` writes
`4lothru.config.json` plus `.github/workflows/publish-guides.yml`, and `publish`
uploads every valid guide. Only the `GUIDE_CLOUD_API_KEY` repository secret is
needed for the generated workflow.

## Architecture

```
                 4lothru
                     │
          ┌──────────┴──────────┐
          │                     │
     Viewer App             SDK Package
     React + Vite          Pure TypeScript
   (describes a guide)   (runs inside the app under test)
          │                     │
          │              ┌──────┼──────┐
          │              │      │      │
          │           Angular React   Vue / Svelte / plain HTML
          │              │      │      │
          └──────────────┴──────┴──────┘
```

- **Viewer** (`apps/viewer`) is the tester-facing page that describes a guide (title, release, step count) and links to the application with a **Start Test** button. It never touches the application's DOM.
- **SDK** (`packages/sdk`) is a zero-dependency-on-frameworks TypeScript package that runs *inside* the application under test. It reads `?trail=&release=` from the URL, loads the guide, and drives the tester through it with a self-contained DOM overlay.
- The viewer and the application under test may be on different origins — the viewer only ever opens the application's URL; it never reaches into a cross-origin iframe. The SDK must be installed inside the target application itself, and the built guide JSON must be served from the application's origin (or supplied through `guideUrl`/`guideBaseUrl`).

Guides are plain YAML committed to Git:

```
guides/
└── releases/
    └── 2026.08.26/
        ├── PAY-1245.yaml
        ├── PAY-1261.yaml
        └── PAY-1278.yaml
```

A guide's URL — `/g/<release>/<TICKET>` — uniquely and immutably identifies that guide version. There's no "latest" alias in the MVP.

The viewer uses a storage-neutral catalog record for each guide:
`id`, `title`, `application`, `release`, `stepCount`, and `startUrl`. The
current implementation reads these records from `/guides/index.json`, while
the viewer's `GuideCatalogRepository` boundary allows a future SaaS API to
serve the same records from a database scoped by team or workspace.

The YAML `id` is the guide's canonical identifier. `4lothru build` writes each guide to
`dist/releases/<release>/<id>.json`, which is the path used by both the viewer and SDK.
Source filenames may differ from their YAML `id`.

## Repository structure

```
apps/
  viewer/            React + Vite viewer (tester-facing guide page)
  demo-app/           React demo banking app with the SDK installed
  angular-fixture/    Minimal Angular app proving SDK framework independence
  run-server/         Local run-history API (SQLite)
  cloud/              Multi-tenant hosted API (accounts, workspaces, billing)
packages/
  4lothru/             4lothru — unified SDK + CLI package
  sdk/                @4lothru/sdk — browser-side guide runtime
  guide-schema/       @4lothru/guide-schema — Zod schema + types for guides
  cli/                 CLI implementation bundled into the `4lothru` package
guides/
  releases/<release>/<TICKET>.yaml
tests/                Playwright end-to-end tests
```

## Create a guide

Create guide files under `guides/releases/<release>/` in your project (this
repository's own guides live there as examples). The release folder name, the
YAML `release` field, and the guide's `id` matter:

```text
guides/
  releases/
    2026.08.26/
      PAY-1245.yaml
```

```yaml
id: PAY-1245
title: Create a Payment
application: demo-bank
release: 2026.08.26

start:
  url: http://localhost:3001/payments/new

steps:
  - id: amount
    target:
      label: Amount
    action: input
    value: "1000"
    autoAdvance: true
    instruction: "Enter 1000 into the amount field."

  - id: beneficiary
    target:
      text: "Beneficiary"
    action: click
    instruction: "Select the beneficiary."

  - id: submit
    target:
      role: button
      name: "Submit Payment"
    action: click
    instruction: "Submit the payment."

  - id: success
    target:
      text: "Payment successful"
    action: verify
    instruction: "Verify that the payment was successful."
```

Run `npx 4lothru validate` from the project root that contains `guides/`.
`npx 4lothru build` reads `guides/releases/` and writes JSON to
`dist/releases/<release>/<id>.json` plus a catalog at `dist/index.json`. The
output is named by YAML `id`, so the source filename does not have to match the
id (but keeping them aligned is less confusing).

Supported actions: `click`, `input`, `select`, `verify`, `navigate`, `wait`. Set `autoAdvance: true` on an `input`, `select`, or `click` step to continue as soon as its required value or action is completed. Guides are declarative — the SDK never executes guide content as code.

An `input` or `select` step is complete once the field holds a value its own constraints accept (`required`, `pattern`, `type`, `min`/`max`, or custom validity). The step's `value` is a suggested entry used in the instruction, not a hard requirement, so a tester can enter anything the field allows:

```yaml
- id: farm-name
  target: { label: "Farm Name" }
  action: input
  value: "MyFarm" # suggestion shown to the tester
  instruction: "Enter a name for the farm."
```

If a test must observe one exact entry, add `exactValue: true`. The value still has to pass the field's own validation:

```yaml
- id: amount
  target: { label: "Amount" }
  action: input
  value: "1000"
  exactValue: true
  instruction: "Enter 1000 into the amount field."
```

With `autoAdvance`, input and select steps continue after the field's `change` event (leaving a text field, or picking a select option), so a valid first keystroke does not skip the rest of a value being typed.

## Reusable scenarios

A guide may be a runnable shared scenario that other guides extend. This keeps stable workflow steps in one place while a ticket guide adds only its feature-specific setup. Base guides and extensions must live in the same release and application; the CLI resolves them into ordinary standalone JSON before the SDK loads them.

```yaml
# PAY-PAYMENT-SUBMISSION.yaml — also runnable on its own
id: PAY-PAYMENT-SUBMISSION
title: Submit a Payment
application: demo-bank
release: 2026.08.26
start: { url: http://localhost:3001/payments/new }
steps:
  - id: amount
    action: input
    target: { label: Amount }
    value: "1000"
    autoAdvance: true
    instruction: "Enter 1000 into the amount field."
  - id: beneficiary
    action: click
    target: { text: Beneficiary }
    autoAdvance: true
    instruction: "Select the beneficiary."
  - id: submit
    action: click
    target: { role: button, name: "Submit Payment" }
    instruction: "Submit the payment."
  - id: success
    action: verify
    target: { text: "Payment successful" }
    instruction: "Verify that the payment was successful."
```

```yaml
# PAY-1245.yaml — inserts feature-specific steps around stable step IDs
id: PAY-1245
title: Create a Payment
application: demo-bank
release: 2026.08.26
extends: PAY-PAYMENT-SUBMISSION
start: { url: http://localhost:3001/payments/new }
steps:
  - id: amount
    action: input
    target: { label: Amount }
    value: "1000"
    before: submit
    instruction: "Enter 1000 into the amount field."
  - id: beneficiary
    action: click
    target: { text: Beneficiary }
    after: amount
    instruction: "Select the beneficiary."
```

Extension steps are additive: each one declares exactly one `before` or `after` anchor using a stable step ID. They cannot replace or remove inherited steps. Use a new base or a standalone guide when a workflow genuinely diverges.

## Install 4lothru

```bash
npm install 4lothru
```

This single package includes the SDK and CLI. Initialize the SDK once at app startup:

```ts
import { Trail } from "4lothru";
Trail.init();
```

That's it. `init()` is a no-op unless the page was opened with `?trail=<id>&release=<release>` (or you pass `guideUrl` explicitly), so it has negligible overhead when no guide is active. The SDK has no dependency on React, Angular, Vue, or Svelte — it works against the raw DOM.

To connect the project to a hosted workspace, sign in once:

```bash
npx 4lothru login --api-url https://guides.example.com
```

The CLI asks for your email and password, fetches the workspace API key, and
stores `GUIDE_CLOUD_API_URL` and `GUIDE_CLOUD_API_KEY` in `.env.local` (added to
`.gitignore`). Then generate the project config and CI workflow:

```bash
npx 4lothru init --cloud
```

This writes the cloud API URL to `4lothru.config.json`, adds a
`guides:publish` script, and generates `.github/workflows/publish-guides.yml`
without writing the key into any tracked file. The workflow publishes guides
on pushes to `main`; add `GUIDE_CLOUD_API_KEY` as a repository secret for CI.
For local publishes, the CLI reads `.env` and `.env.local` automatically.

You can also skip `login` and run `npx 4lothru init --cloud --api-url ...`,
then paste a key from the viewer's **Settings** page. Workspace owners and
admins can reveal and copy it there.

## Set up checks and nightly scans

When the package is installed in an interactive terminal, its postinstall hook
offers a short setup. Package managers that block dependency build scripts will
skip it; you can always run the wizard explicitly:

```bash
npx 4lothru init
```

The wizard asks for the application name, the environment to check, and whether
you want:

- a `guides:check` package script,
- `@playwright/test` for browser checks,
- a nightly `.github/workflows/guide-health.yml` scan,
- GitHub issues when the nightly scan fails.

It writes `4lothru.config.json`, which `4lothru check` reads by default. In CI,
set `GUIDE_TARGET_BASE_URL` (and optionally `GUIDE_APPLICATION` and
`GUIDE_BASE_URL`) to point the same workflow at a preview or staging URL
without editing the config.

## Target elements

The SDK resolves a step's target against the live DOM, without requiring you to sprinkle `data-guide-*` attributes across your components. Strategies are tried in priority order until one matches:

| Strategy | Example | Notes |
|---|---|---|
| `testId` | `target: { testId: submit-payment }` | Matches `[data-testid="..."]` |
| `role` + `name` | `target: { role: button, name: Submit Payment }` | Matches by ARIA role and accessible name |
| `label` | `target: { label: Amount }` | Matches an associated `<label>` |
| `text` | `target: { text: Beneficiary }` | Matches visible text content |
| `selector` | `target: { selector: "#submit-payment" }` | Raw CSS selector, last resort |

A single target can combine strategies as fallbacks (e.g. `testId` + `selector`); the resolver tries them in the order above. If nothing matches within 10 seconds, the SDK shows a **Target Not Found** error with diagnostics instead of silently skipping the step.

`4lothru validate` warns about targets that rely only on a raw CSS `selector`, because those break when classes or markup change. Use `--strict` in CI to make those warnings fail the build.

## Releases

Releases are directories, not database rows:

```
guides/releases/<release>/<TICKET>.yaml
```

A guide's URL (`/g/<release>/<TICKET>`) is immutable — release + ticket uniquely identifies that guide version.

## Framework compatibility

The SDK is pure TypeScript with zero framework dependencies. It works identically in:

- **React** — see `apps/demo-app`
- **Angular** — see `apps/angular-fixture` (same `4lothru` package, no Angular-specific code)
- **Vue**, **Svelte**, **plain HTML/JS** — the SDK only touches `document`/`window`; the plain global build (`dist/index.global.js`) can be dropped in with a `<script>` tag

SPA route changes (React Router, Vue Router, Angular Router, or anything else) are detected generically by wrapping `history.pushState`/`replaceState` and listening for `popstate` — no framework-specific router integration is required.

## Hosted cloud mode

`apps/cloud` is the multi-tenant product layer for teams that need shared
history and scheduled checks, while the SDK, CLI, and local viewer remain free
and self-hostable.

### Data ownership

- **Local mode** reads guides from YAML in your repository and needs no server
  or database.
- **Cloud mode splits the control plane from the data plane.** The control
  database holds accounts, sessions, teams/workspaces, memberships, invites, API
  keys, billing, audit metadata, and an **encrypted** connection string per
  workspace. It never stores guide content, runs, steps, screenshots, or health
  data.
- **Workspace data lives in the customer's PostgreSQL.** When an owner connects
  a database in **Settings**, the API creates a dedicated schema
  (`_4lothru_<workspace-id>`), copies any existing workspace data into it, and
  removes the control-plane copy. Guides, runs, screenshots, and health are read
  and written only from that database.
- **Self-hosted deployments** can use one Postgres instance for both planes by
  setting `DATABASE_URL`; workspace data still goes to the same database unless
  a workspace connects a separate one.
- There is **no telemetry**. The SDK reports run events only when the viewer or
  CLI explicitly supplies an API URL and workspace key.

See [`docs/self-hosting.md`](docs/self-hosting.md) for a production deployment
against your own Postgres.

```bash
pnpm cloud:dev
```

This starts the cloud API on `http://localhost:8788`, the viewer in cloud mode
on `http://localhost:5173`, and the demo application on `http://localhost:3001`.
Create a workspace, sign in, and open
**Billing** to see plan limits and usage.

- **Free** — 1 member, 3 hosted guides, 7-day run history, local checks.
- **Team** — 25 members, 100 hosted guides, 90-day history, scheduled checks and integrations.
- **Enterprise** — unlimited members and guides, 365-day history, SSO and self-hosting.

The control plane needs `DATABASE_URL`, which is required in production. Set
`WORKSPACE_DB_SECRET` to encrypt workspace connection strings. Local development
uses an embedded Postgres (PGlite) under `.data/cloud` and never runs in
production. Copy `apps/cloud/.env.example` to `apps/cloud/.env` for SMTP, OIDC,
and Stripe settings; `.env` is gitignored.
Stripe checkout and the customer portal activate when `STRIPE_SECRET_KEY`,
`STRIPE_PRICE_TEAM`, and `STRIPE_WEBHOOK_SECRET` are configured. See
[`apps/cloud/README.md`](apps/cloud/README.md) for the API surface and setup.

Publish guides into a workspace with the CLI:

```bash
GUIDE_CLOUD_API_URL=http://localhost:8788 GUIDE_CLOUD_API_KEY=4l_... \
pnpm guides:publish --application demo-bank --release 2026.08.26
```

To publish automatically from CI, [`.github/workflows/publish-guides.yml`](.github/workflows/publish-guides.yml)
runs on pushes to `main` that touch `guides/releases/**`. Configure these in the
repository settings:

- **Variable** `GUIDE_CLOUD_API_URL` — public URL of the cloud API.
- **Secret** `GUIDE_CLOUD_API_KEY` — workspace API key.
- Optional **variables** `GUIDE_APPLICATION` and `GUIDE_RELEASE` to limit which
  local guides are published.

The API must be reachable from GitHub's runners; `http://localhost:8788` only
works with a self-hosted runner or a tunnel. Publishing is an upsert, so
deleting a YAML file does not delete the hosted guide, and a guide created in
the viewer's editor is overwritten when a local guide with the same release and
id is published. Run `npx 4lothru init --cloud` to generate this workflow in
another project.

Workspace owners and admins can open **Settings** in the cloud viewer to reveal
and copy the workspace API key, along with ready-to-run CLI and CI snippets.

The hosted viewer switches its catalog and guide loading to the workspace API.
`Start Test` creates a short-lived signed guide URL so the application under
test can fetch the guide without a workspace session.

The cloud app also includes invite emails over SMTP, generic OIDC SSO
(Google/Microsoft/Okta), an in-browser JSON/YAML editor at `/editor` (paste
recorded YAML directly), private guides visible only to their creator and
admins, audit logs, rate limiting, and hourly session/invite cleanup. See
[`apps/cloud/README.md`](apps/cloud/README.md) for the environment variables and
[`docs/handoff.md`](docs/handoff.md) for implementation status and next steps.

Run ingestion uses a workspace API key (`x-4lothru-key`) so the SDK can report
from the application under test; management endpoints use an HTTP-only session
cookie and are scoped by workspace. In cloud mode the viewer passes `api`,
`key`, and `viewer` query params to the application; `Trail.init()` reads them
automatically, so the host app does not need cloud-specific code.

## CLI

```bash
npx 4lothru init      # interactive setup for config, checks, and nightly scans
npx 4lothru login     # sign in and save a workspace API key to .env.local
npx 4lothru init --cloud --api-url https://guides.example.com  # add cloud publishing
npx 4lothru validate   # validates every YAML guide under guides/releases/
npx 4lothru validate --strict  # also fails on maintenance warnings
npx 4lothru build      # converts YAML guides into static JSON under dist/releases/
npx 4lothru check --base-url https://staging.example.com  # run every guide in a browser
npx 4lothru publish --api-url https://guides.example.com --api-key 4l_...  # push to a cloud workspace
npx 4lothru preview    # starts a local viewer server for manual testing
```

`4lothru build` names each JSON asset from the guide's YAML `id`, not from the
source filename, and writes a guide catalog to `dist/index.json`. In a
deployed application, serve `dist/` at the configured guide base path (by
default `/guides`) so the catalog is available at `/guides/index.json` and
guide assets are available under `/guides/releases/`.

`validate` output:

```
✓ PAY-1245.yaml
✓ PAY-1261.yaml
✓ PAY-1278.yaml

3 guides valid.
```

Errors point at the exact file, step, and field:

```
✗ PAY-9999.yaml

steps[0].target:
Target is required.
```

## Testing

```bash
pnpm test        # Vitest unit tests (schema, target resolution, DOM watcher, ...)
pnpm test:e2e    # Playwright flows plus every guide on configured local apps
pnpm guides:check --base-url https://staging.example.com --application demo-bank
```

The compatibility runner executes every cataloged guide whose `start.url`
origin is configured. Configure it with `GUIDE_TARGET_ORIGINS` (comma-separated
origins; defaults to the local demo apps) and optional `GUIDE_APPLICATION`,
`GUIDE_RELEASE`, and `GUIDE_ID` filters. Unconfigured external applications are
reported as skipped; add their app server to that config before treating them as
CI-covered.

`guides:check` runs the same guide flow against any environment. It reads the
catalog from `--guide-base-url` (default: `<base-url>/guides`), rewrites each
guide's start URL onto the target origin, drives every step in Chromium, and
exits non-zero on a missing target, failed navigation, or rejected input. Use
`--json` for a machine-readable report; `--timeout`, `--headed`, and the
`GUIDE_*` environment variables are also supported.

## Keeping guides healthy

Treat a guide as a test of the UI contract, not as documentation. The contract
breaks when a route changes, an element is renamed or deleted, a label changes,
or a value is no longer accepted. Four layers keep that visible:

1. **Stable targets.** Prefer `testId`, `role` + `name`, `label`, or `text`.
   `pnpm guides:validate` warns when a step only has a raw CSS `selector`;
   `pnpm guides:validate --strict` makes those warnings fail CI.
2. **PR checks.** Keep guides in the application repository and run
   `pnpm guides:check --base-url <preview-url>` on every pull request. A UI
   change that breaks a guide fails the same PR that changed the UI.
3. **Scheduled drift checks.** `.github/workflows/guide-health.yml` runs nightly.
   Set the `GUIDE_TARGET_BASE_URL` repository variable to your staging URL, plus
   optional `GUIDE_APPLICATION` and `GUIDE_BASE_URL` variables. Without it the
   workflow runs the local Playwright suite. Failures open or update a GitHub
   issue; a later successful run closes it.
4. **Run history.** The viewer shows each guide's last run status, pass rate, and
   last failed step from the run API.

When the application genuinely moves on, create the replacement guide and mark
the old one:

```yaml
status: superseded
supersededBy:
  release: 2026.09.01
  id: PAY-1245
```

`status` is `active` (the default), `superseded`, or `archived`. The catalog and
viewer show the lifecycle badge, and a superseded guide links to its replacement
instead of leaving testers on a dead URL.

## Browser recording (local-first)

The SDK can capture clicks and form changes in the host application and export
the result as a schema-valid YAML guide. Recording stays entirely in the
browser; no account, backend, or telemetry is required.

```ts
import { Trail } from "4lothru";

const recording = Trail.startRecording({
  id: "PAY-RECORDED",
  title: "Recorded payment flow",
  application: "demo-bank",
  release: "2026.08.26",
});

// After exercising the application:
recording.stop();
recording.download(); // downloads PAY-RECORDED.yaml
```

The recorder infers stable targets from `data-testid`, labels, ARIA labels,
and element IDs. Mark recorder controls with
`data-trail-recorder-ignore` so they are excluded from the output. The demo
application includes **Start recording** and **Stop recording & download YAML**
controls. The viewer's **Allow recording** setting is persisted locally and
passed to the target application when a guide is started; recording controls
remain hidden when it is disabled.

## Package releases

The `4lothru` package and its implementation packages use
[Changesets](https://github.com/changesets/changesets) for Semantic Versioning,
changelogs, and npm releases. Applications, guides, and
the private workspace root are not versioned or published. See
[the release guide](docs/releases.md) for the required pull-request and
publishing process.

## What's intentionally not built (local MVP)

The local-first SDK and viewer intentionally omit accounts, cloud hosting, and
billing. The optional `apps/cloud` app adds multi-tenant accounts, workspaces,
hosted run history, and Stripe subscriptions for teams that need them.

Still out of scope for the core package: AI-generated guides, native
Jira/Azure DevOps integrations, analytics, and authentication in the local
viewer. The schema and architecture do not prevent adding them later.

Browser recording is intentionally included as a local-first MVP capability.
It only exports YAML in the browser; it does not persist recordings to a
database or upload them to a service.

## Run history and screenshots

When a guide is started, the SDK creates a run in the local SQLite run API.
The viewer records the overall status and each step's status. If **Allow
recording** is enabled, the application shows a recording indicator and
captures a screenshot whenever a step is completed. Screenshots are available
from the guide's **View test runs** page and can be downloaded individually.

The local API stores its database at `.data/runs.sqlite`. In a deployed
environment, route `/api` from the viewer and target application to the
run-history service, and configure the SDK's `runApiUrl` when the API is not
available at `/api`.
