# 4lothru

Create interactive, step-by-step browser guides that run directly inside your
application. `4lothru` combines a framework-independent TypeScript SDK with a CLI
for validating, importing, and building YAML guide files. There is no database,
backend, or billing component.

## Install

```bash
npm install 4lothru
```

Initialize the browser SDK once at app startup:

```ts
import { Trail } from "4lothru";

Trail.init();
```

The SDK is inactive unless the application was opened with a guide, so normal
application usage is unaffected.

## Guide files

Place guides in your project as YAML files under `guides/releases/`:

```text
guides/
  releases/
    <release>/
      <guide>.yaml
```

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
    target:
      label: Amount
    action: input
    value: "1000"
    instruction: "Enter 1000 into the amount field."
```

`value` is a suggested entry. An input or select step completes when the field
holds any value its own constraints accept. Add `exactValue: true` when a test
must observe one specific entry.

Guides self-heal when labels, IDs, or copy change slightly: semantic targets are
tried first, then a previously learned target, then a fuzzy match using the
recorded target fingerprint. Healed steps are marked in the evidence.

## Record guides and share them as YAML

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
recording.stop();
recording.download(); // PAY-RECORDED.yaml
```

The viewer also has a built-in **Record a guide** flow at `/record`: enter your
application URL, perform the feature steps in the opened app tab, and the steps
are streamed live to the viewer and saved directly to its guide library. The
target app only needs `Trail.init()` installed.

Anyone can recreate the guide from that YAML: import it in the viewer’s
`/editor`, or run `npx 4lothru import PAY-RECORDED.yaml`.

## Evidence screenshots and tickets

When a guide runs from the viewer, each completed step captures a screenshot and
saves it locally in the browser (IndexedDB) grouped by feature, with the linked
ticket. The viewer streams evidence from the application via `postMessage` and
shows it at `/g/<release>/<id>/evidence` and `/evidence`, where you can view and
download screenshots, copy an evidence link, download a self-contained HTML
report, export/import JSON bundles, and edit the ticket link. No server or
database is involved.

## CLI

```bash
npx 4lothru init               # interactive setup for checks and nightly scans
npx 4lothru validate           # validates YAML guides under guides/releases/
npx 4lothru validate --strict  # also fails on maintenance warnings
npx 4lothru import <file>      # import a recorded YAML/JSON guide
npx 4lothru build              # writes JSON assets to dist/releases/ and dist/index.json
npx 4lothru check --base-url https://staging.example.com  # run every guide in a browser
npx 4lothru preview            # starts a local viewer server for manual testing
```

See the [full documentation](https://github.com/ndivhomakhuvha/4lothru#readme)
for guide syntax, self-healing, evidence, reusable scenarios, and release
workflows.
