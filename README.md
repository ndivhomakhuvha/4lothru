# 4lothru

Interactive guides for any application — for testers, developers, and anyone learning a feature.

No database, no backend, no billing. Guides are YAML, evidence screenshots stay in the browser, and a recorded guide can be shared as one YAML file.

## Quick start

```bash
pnpm install
pnpm dev
```

Open:

- Viewer: http://localhost:5173
- Demo app: http://localhost:3001

Pick a release and guide, click **Start Test**, and follow the steps inside the app.

## Record a guide (no manual writing)

1. Open http://localhost:5173/record
2. Enter the application URL you want to record and the guide details.
3. Click **Open application & record**.
4. In the app tab, log in or set up first if needed, then click **Start recording** in the floating bar.
5. Perform the feature steps. They appear live in the viewer.
6. Use **Pause / Resume** to skip unrelated actions and **Undo last** for mistakes.
7. Click **Stop & save**. The guide is saved to your browser library and can be opened, edited, downloaded as YAML, or run with **Start Test**.

The guide starts at the page where you clicked **Start recording**.

### Recording an app that doesn’t have 4lothru installed

The floating bar comes from the 4lothru SDK. If it doesn’t appear, the viewer shows **Recorder not detected**.

- **Option A:** add the SDK to your app:
  ```ts
  import { Trail } from "4lothru";

  Trail.init();
  ```
- **Option B:** click **Copy recorder script** in the viewer, paste it into the app tab’s DevTools console, and press Enter. Or drag the bookmarklet to your bookmarks bar and click it on the app tab. This starts the same recorder without editing the app.

## Share a recorded guide

A recorded YAML guide is everything someone needs to recreate the same flow:

- **Viewer:** go to `/editor`, paste or import the YAML/JSON, click **Save to browser library**, then **Start Test**.
- **Repository:**
  ```bash
  pnpm guides:import path/to/guide.yaml
  pnpm guides:validate
  pnpm guides:build
  ```

## Guides

```yaml
id: PAY-1245
title: Create a Payment
application: demo-bank
release: 2026.08.26
feature: Payments
ticket:
  id: PAY-1245
  url: https://jira.example.com/browse/PAY-1245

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

  - id: success
    target:
      text: "Payment successful"
    action: verify
    instruction: "Verify that the payment was successful."
```

Supported actions: `click`, `input`, `select`, `verify`, `navigate`, `wait`.

- `feature` groups evidence screenshots.
- `ticket` accepts a URL string or `{ id, url, label, system }` for any ticketing system.
- `autoAdvance: true` continues automatically after an action.
- `exactValue: true` requires the guide’s exact value.
- `extends: BASE-GUIDE` reuses a base guide.
- `status: active | superseded | archived` handles lifecycle.

## Login and prerequisites

Record only the feature: log in before pressing **Start recording**, or pause while doing unrelated work.

For testers who may need to sign in, reuse a base guide and make its steps self-skipping:

```yaml
# LOGIN.yaml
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
```

```yaml
# FEATURE-42.yaml
id: FEATURE-42
title: Change workspace config
application: my-app
release: 2026.08.26
extends: LOGIN
start: { url: https://app.example.com/settings/config }
steps:
  - id: change-config
    after: login-email
    target: { label: "Max retries" }
    action: input
    value: "3"
    instruction: "Set max retries to 3."
```

If the tester is already logged in, steps with an unmet `when` condition are marked **skipped** in evidence.

## Evidence and tickets

When a guide runs from the viewer, every completed step captures a screenshot automatically.

- View evidence on the guide page or at `/evidence`.
- Each run is grouped by guide/feature and includes the linked ticket.
- Attach or change a ticket link directly in the viewer.
- View/download screenshots, copy an evidence link, download a self-contained HTML report, or export/import JSON evidence bundles.

Evidence is stored locally in the browser (IndexedDB). Nothing is uploaded.

## Self-healing guides

When the app changes, the SDK tries:

1. The declared target (`testId`, `role` + `name`, `label`, `text`, `selector`)
2. A previously learned target
3. A fuzzy match using the recorded fingerprint (tags, labels, text, paths, classes)

If it adapts a step, the overlay shows a notice and the evidence marks the step as self-healed. If no match is safe, it shows **Target Not Found** with diagnostics.

## CLI

```bash
npx 4lothru validate              # validate YAML guides
npx 4lothru validate --strict     # fail on selector-only targets
npx 4lothru build                 # build dist/releases/*.json + dist/index.json
npx 4lothru import <file>         # import a recorded YAML/JSON guide
npx 4lothru check --base-url https://staging.example.com
npx 4lothru init                  # config + optional nightly health workflow
npx 4lothru preview               # start local viewer
```

## Testing

```bash
pnpm test
pnpm test:e2e
pnpm typecheck
```
