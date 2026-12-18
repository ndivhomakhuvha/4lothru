# 4lothru

Interactive, step-by-step guides for any application — for testers, developers, and anyone who wants to learn how a feature works.

There is **no database, no server-side storage, and no billing/payments**. Guides are YAML files, evidence screenshots are saved locally in the browser, and a guide recorded for a feature can be shared as a single YAML file so someone else can recreate and run the exact same guide.

## What is 4lothru?

4lothru lets you record or describe how a feature works once. A tester opens the guide, clicks **Start Test**, and the application opens with an interactive overlay highlighting each element in turn. Each completed step captures a screenshot as test evidence, attached to the feature and optionally linked to a ticket in any ticketing system.

```
Record / import a feature guide (YAML)
        ↓
4lothru validate / build
        ↓
Tester opens viewer → Start Test
        ↓
Interactive guide runs inside the application
        ↓
Screenshots + step status saved as feature evidence
        ↓
Attach ticket link / download HTML report / copy evidence link
```

## Quick start

```bash
pnpm install
pnpm dev
```

This starts:

- the **viewer** at http://localhost:5173
- the **demo application** at http://localhost:3001

Open the viewer, choose a release, select a guide, and click **Start Test**. The application opens in a new tab with the guide running; completed steps are captured as evidence and streamed back to the viewer automatically.

## Repository structure

```
apps/
  viewer/             React + Vite viewer (catalog, guide page, evidence, YAML importer)
  demo-app/           React demo application with the SDK and browser recorder installed
packages/
  4lothru/            Unified SDK + CLI package
  sdk/                Browser-side guide runtime, recorder, evidence capture, self-healing
  guide-schema/       Zod schema + types for guides, tickets, evidence, and catalogs
  cli/                validate / build / import / check / init / preview
guides/
  releases/<release>/<TICKET>.yaml
tests/                Playwright end-to-end tests
```

## Create a guide without writing it manually

The SDK can record a feature in the browser and export a schema-valid YAML guide:

```ts
import { Trail } from "4lothru";

const recording = Trail.startRecording({
  id: "PAY-RECORDED",
  title: "Recorded payment flow",
  application: "demo-bank",
  release: "2026.08.26",
  feature: "Payments",
  ticket: { id: "PAY-1245", url: "https://jira.example.com/browse/PAY-1245" },
});

// Exercise the application, then:
recording.stop();
recording.download(); // downloads PAY-RECORDED.yaml
```

The recorder captures clicks, inputs, and selects, and records a semantic **fingerprint** alongside each target so the guide can self-heal when the UI changes. Controls marked `data-trail-recorder-ignore` are ignored. Password fields are never recorded.

The demo application shows **Start recording** / **Stop recording & download YAML** when opened with `?recording=1`.

### Record by opening your application from the viewer

Open http://localhost:5173/record (or click **● Record a guide** on the home page):

1. Enter the application URL you want to record, plus the guide id, title, application, release, feature, and optional ticket link.
2. Click **Open application & record**. The application opens in a new tab with a floating recorder bar.
3. By default the recorder opens **ready/paused** so you can log in, complete SSO, or navigate to the exact feature page first. Press **Start recording** in the app bar (or in the viewer). The guide’s `start.url` becomes the page where recording began.
4. Perform only the feature steps you need — clicks, inputs, and selects appear live in the viewer and are saved as a draft across page reloads/navigations.
5. Use **Pause** / **Resume** to skip unrelated detours and **Undo last** to remove a mistaken step.
6. Click **Stop & save** in either tab (or just close the application tab). The recording is validated, saved to the viewer’s browser library, and appears in the catalog.
7. Open the saved guide, edit its YAML, download it, or click **Start Test** immediately.

The target application needs the 4lothru SDK to show the floating recorder bar. If it doesn’t connect, the viewer shows a **Recorder not detected** notice after a few seconds with two options:

1. **Install the SDK in the app:** add `import { Trail } from "4lothru"; Trail.init();` at startup.
2. **Inject the recorder without editing the app:** click **Copy recorder script** and paste it into the application tab’s DevTools console, or drag the **Record this app (bookmarklet)** link to your bookmarks bar and click it while on the application tab. It loads `/sdk.global.js` from the viewer and starts the same floating recorder bar. Sites with a strict Content-Security-Policy may block bookmarklets; use option 1 there.

### Prerequisites like login, SSO, or setup work

There are two complementary ways to keep feature guides focused:

**1. Record only the feature.** Leave **Let me log in / set up first** checked (the default), do your login/setup in the app tab, then press **Start recording** at the feature page. Pause/resume recording if unrelated work happens mid-flow, and undo accidental steps.

**2. Share a reusable prerequisite/base guide.** Put login or setup in its own base guide and extend it from a feature guide. Only the feature-specific steps live in the feature guide; both run as one resolved guide. Mark prerequisite steps with `setup: true` so evidence labels them as setup.

```yaml
# LOGIN.yaml — reusable prerequisite base
id: LOGIN
title: Sign in
application: my-app
release: 2026.08.26
start: { url: https://app.example.com/login }
steps:
  - id: login-email
    setup: true
    when:
      present: { label: Email }
      timeoutMs: 1200
    target: { label: Email }
    action: input
    value: "tester@example.com"
    instruction: "Enter your email."
  - id: login-password
    setup: true
    when:
      present: { label: Password }
      timeoutMs: 1200
    target: { label: Password }
    action: input
    value: "secret"
    instruction: "Enter your password."
  - id: login-submit
    setup: true
    when:
      present: { role: button, name: Sign in }
      timeoutMs: 1200
    target: { role: button, name: Sign in }
    action: click
    instruction: "Sign in."
  - id: logged-in
    target: { role: link, name: Log out }
    action: verify
    instruction: "Verify that you are signed in."
```

```yaml
# FEATURE-42.yaml — only the feature steps; login is inherited
id: FEATURE-42
title: Change workspace config
application: my-app
release: 2026.08.26
extends: LOGIN
start: { url: https://app.example.com/settings/config }
steps:
  - id: change-config
    after: logged-in
    target: { label: "Max retries" }
    action: input
    value: "3"
    instruction: "Set max retries to 3."
```

`when` conditions make prerequisite steps self-skipping: if the tester is already signed in (no Email/Password/Sign in targets present), those steps are automatically marked `skipped` instead of failing or delaying the feature. Conditions support `present`, `absent`, and `timeoutMs`. Per-step `timeoutMs` is also supported on targets.

### Share a recorded YAML guide with someone else

Anyone can recreate the exact same guide from the YAML file alone:

- **In the viewer:** open `/editor` (or **Import YAML**), import the `.yaml`/`.json` file or paste it, click **Save to browser library**, then **Start Test**. Imported guides are stored in that browser and can be edited or downloaded again.
- **In a repository:** run `npx 4lothru import <file.yaml>` to place the guide at `guides/releases/<release>/<id>.yaml`, then `npx 4lothru validate`, `npx 4lothru build`, and commit it.

## Guide YAML

```yaml
id: PAY-1245
title: Create a Payment
application: demo-bank
release: 2026.08.26
feature: Payments
ticket:
  id: PAY-1245
  url: https://jira.example.com/browse/PAY-1245
  system: jira

start:
  url: http://localhost:3001/payments/new

steps:
  - id: amount
    target:
      label: Amount
      fingerprint:
        tag: input
        role: textbox
        label: Amount
    action: input
    value: "1000"
    autoAdvance: true
    instruction: "Enter 1000 into the amount field."

  - id: submit
    target:
      role: button
      name: "Submit Payment"
    action: click
    autoAdvance: true
    instruction: "Submit the payment."

  - id: success
    target:
      text: "Payment successful"
    action: verify
    instruction: "Verify that the payment was successful."
```

- `feature` groups evidence screenshots for a feature. It defaults to the guide id.
- `ticket` accepts either a URL string or an object (`id`, `url`, `label`, `system`). Any ticketing system works; there is no vendor-specific integration. Ticket links can also be attached/updated from the viewer’s guide and evidence pages.
- `fingerprint` is optional semantic metadata used for self-healing. The browser recorder writes it automatically.

### Why 4lothru keeps working when the app changes

Step targets are resolved in layers:

1. **Exact strategies** — `testId`, `role` + `name`, `label`, `text`, `selector` (in that order). Multiple strategies can be combined as fallbacks on one target.
2. **Learned locator** — if a previous run self-healed a step, the adapted target is remembered in the browser and tried next.
3. **Fuzzy self-healing** — the SDK scores visible elements using the target, its fingerprint (`tag`, `type`, `role`, `label`, `placeholder`, `text`, `nearbyText`, `path`, `classes`), and the step action. A confident match lets the guide continue, shows an “Adapted to a recent UI change” note, and records the healed target in the evidence.

If nothing is similar enough, the overlay shows a clear **Target Not Found** error with diagnostics instead of silently doing the wrong thing.

### Supported actions

`click`, `input`, `select`, `verify`, `navigate`, `wait`.

An `input` or `select` step is complete once the field holds any value its own constraints accept (`required`, `pattern`, `type`, `min`/`max`, custom validity). Set `exactValue: true` when a test must observe one specific entry. `autoAdvance: true` continues as soon as the action is complete on a `change` event.

### Reusable scenarios

A guide can extend a base guide in the same release/application. Extension steps are additive and declare one anchor (`before` or `after` a stable step id):

```yaml
id: PAY-1245
title: Create a Payment
application: demo-bank
release: 2026.08.26
extends: PAY-PAYMENT-SUBMISSION
start: { url: http://localhost:3001/payments/new }
steps: []
```

### Lifecycle

```yaml
status: superseded # active (default) | superseded | archived
supersededBy:
  release: 2026.09.01
  id: PAY-1245
```

## Test evidence screenshots

Evidence screenshots are captured automatically as each step completes (and on failure) when a guide is run from the viewer. The overlay itself is excluded from the screenshots so they show the application state.

- **Saved per feature:** runs are stored in the browser’s local evidence store (IndexedDB, database name `4lothru-evidence`), grouped by `release` / guide id / `feature`, with the linked `ticket`. There is no server or database service.
- **Live handoff:** when the viewer starts the application in a new tab, the SDK streams each step’s screenshot to the viewer via `postMessage`, so the viewer can display evidence from another origin.
- **Evidence page:** open **View evidence & screenshots** on a guide or `/evidence` for everything. Each run shows step status, screenshots, self-healed step details, and the ticket link.
- **Attach to a ticket:** copy the evidence link for the ticket, open the ticket link directly, or download a self-contained **HTML report** with embedded screenshots to attach/upload. A **JSON bundle** can be downloaded and imported into another browser via **Import evidence**.
- **Local-only by design:** evidence never leaves the browser unless you download it or copy a link. Direct guide URLs (without the viewer) still save evidence in the application origin’s local store.

## Install the SDK in your application

```bash
npm install 4lothru
```

```ts
import { Trail } from "4lothru";

Trail.init();
```

`init()` is a no-op unless the page was opened with `?trail=<id>&release=<release>`, `?guide=<url>` (a built JSON URL or an imported `data:` URL), or a previously active guide is being resumed. It has no framework dependency — it works with React, Angular, Vue, Svelte, or plain HTML.

Serve built guide JSON from the application origin under `/guides` (or configure `guideBaseUrl` / `guideUrl`).

## CLI

```bash
npx 4lothru init                       # config + optional nightly health workflow
npx 4lothru validate                   # validate YAML guides under guides/releases/
npx 4lothru validate --strict          # fail on selector-only targets
npx 4lothru import <file.yaml>         # import a recorded/shared YAML guide
npx 4lothru build                      # write dist/releases/*.json + dist/index.json
npx 4lothru check --base-url https://staging.example.com
npx 4lothru preview                    # start the local viewer
```

`4lothru build` names each asset from the YAML `id`, writes the catalog to `dist/index.json`, and includes `feature` and `ticket` metadata. `4lothru check` runs guides in Chromium and exits non-zero when a target is missing, navigation fails, or input is rejected. `4lothru init` writes `4lothru.config.json` and can generate `.github/workflows/guide-health.yml`.

## Testing

```bash
pnpm test        # Vitest unit tests (schema, targets, self-healing, recorder, evidence)
pnpm test:e2e    # Playwright flows, evidence capture, and every local guide
pnpm guides:validate:strict
pnpm guides:build
```

## What is intentionally not built

- No database, hosted accounts, workspaces, sync, billing, or payments.
- No vendor-specific Jira/Azure DevOps integration — ticket links are generic URLs.
- No telemetry. Nothing is uploaded.
- Browser `localStorage` / IndexedDB holds imported guides, healed targets, and evidence locally; clear site data to reset.
