# 4lothru

Interactive application guides with a small browser SDK and CLI. No database, backend, or billing.

## Install

```bash
npm install 4lothru
```

The install automatically adds the SDK to your app’s entry file — `src/main.tsx` for Vite React, `src/index.tsx` for Create React App, and `src/main.ts` for Angular:

```ts
import { Trail } from "4lothru";

void Trail.init();
```

If your entry file is not detected automatically, add those lines yourself. `Trail.init()` is inactive unless a guide or recording session is requested.

## Record a guide

From the viewer’s **Record a guide** page (`/record`), enter your app URL and perform the feature steps. The floating recorder bar lets you pause/resume, undo steps, and save the guide as YAML in the viewer’s browser library.

If the app does not load the SDK yet, copy the recorder script from the viewer and paste it in the app tab’s DevTools console (or use the bookmarklet).

## Guides are YAML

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
  url: https://app.example.com/payments/new
steps:
  - id: amount
    target: { label: Amount }
    action: input
    value: "1000"
    instruction: "Enter 1000 into the amount field."
```

- Share the YAML file and import it in `/editor`, or run `npx 4lothru import guide.yaml`.
- Use `extends` with a reusable base guide for login/setup flows.
- Add `when: { present: ..., absent: ... }` to skip prerequisite steps when already done.
- Targets self-heal when labels, text, IDs, or markup change slightly.

## Evidence

Running a guide from the viewer captures a screenshot per step and links it to the guide’s feature and ticket. Screenshots include a red arrow and action/value label pointing at the step target (added only to the captured image, not the live page). Evidence is saved locally in the browser (IndexedDB), and each guide page lists all recorded runs with links to their evidence. View it from the guide page or `/evidence`; rename or delete runs and their evidence, download screenshots, or export an HTML report/JSON bundle. Locally shared runs are also merged into the guide page and evidence list, and renaming/deleting updates their shared files too.

To share evidence with someone else from the local viewer, use **Share all runs** (or **Share run** for one run). It writes runs to `evidence/<release>/<guideId>/<runId>.json` and copies a `/shared-evidence/...` link that renders all shared runs and screenshots in any browser that can reach the running viewer server. Keep the viewer running while the link is in use, or commit/deploy the exported `shared-evidence/` files with the viewer. Use `FOUR_LOTHRU_SHARED_EVIDENCE_DIR` to change the shared evidence folder. The plain `/g/<release>/<guideId>/evidence` page is browser-local and does not include runs from other browsers until they are shared or imported.

## CLI

```bash
npx 4lothru validate
npx 4lothru build
npx 4lothru import <file.yaml>
npx 4lothru check --base-url https://staging.example.com
npx 4lothru init
npx 4lothru preview
```

See the [full documentation](https://github.com/ndivhomakhuvha/4lothru#readme).
