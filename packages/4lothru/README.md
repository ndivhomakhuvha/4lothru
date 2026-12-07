# 4lothru

Create interactive, step-by-step browser testing guides that run directly
inside your application. `4lothru` combines a framework-independent TypeScript
SDK with a CLI for validating and building guide files.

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

- `<release>` is the release folder name (for example `2026.08.26`).
- The YAML `release` field must match the release directory name.
- The YAML `id` is the guide's canonical ID. `4lothru build` writes
  `dist/releases/<release>/<id>.json` (named by `id`, not the source filename).
- `start.url` should point to the page in your application where the guide begins.

Example:

```yaml
id: PAY-1245
title: Create a Payment
application: demo-bank
release: 2026.08.26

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

Mark obsolete guides instead of deleting them:

```yaml
status: superseded
supersededBy:
  release: 2026.09.01
  id: PAY-1245
```

`status` is `active` (default), `superseded`, or `archived`.

## CLI

Run these commands from the project root that contains `guides/`:

```bash
npx 4lothru init               # interactive setup for checks and nightly scans
npx 4lothru validate           # validates YAML guides under guides/releases/
npx 4lothru validate --strict  # also fails on maintenance warnings
npx 4lothru build              # writes JSON assets to dist/releases/ and dist/index.json
npx 4lothru check --base-url https://staging.example.com  # run every guide in a browser
npx 4lothru publish --api-url https://guides.example.com --api-key 4l_...  # push to a cloud workspace
npx 4lothru preview            # starts a local viewer server for manual testing
```

`4lothru init` writes `4lothru.config.json` and can generate a nightly
`.github/workflows/guide-health.yml`. `4lothru check` uses the config by default
and needs `@playwright/test` plus `npx playwright install chromium`.

The CLI validates the guide contract and produces the JSON assets consumed by
the browser SDK. Serve `dist/` from your application (by default at `/guides`)
so the built guide JSON is available to the SDK.

See the [full documentation](https://github.com/ndivhomakhuvha/4lothru#readme)
for guide syntax, reusable scenarios, deployment, and release workflows.
