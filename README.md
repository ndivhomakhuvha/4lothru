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

## CLI

```bash
npx 4lothru validate   # validates every YAML guide under guides/releases/
npx 4lothru build      # converts YAML guides into static JSON under dist/releases/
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
```

The compatibility runner executes every cataloged guide whose `start.url`
origin is configured in `playwright.config.ts`. Unconfigured external
applications are reported as skipped; add their app server to that config
before treating them as CI-covered.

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

## What's intentionally not built (MVP scope)

Per the product spec, the following are out of scope for this MVP but the
schema/architecture doesn't prevent adding them later: AI-generated guides,
Jira/Azure DevOps/GitHub integrations, test result storage, screenshots,
analytics, authentication, and cloud hosting.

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
