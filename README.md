# 4lothru

Interactive guides for any application — for testers, developers, and anyone learning a feature.

No database, no backend, no billing. Guides are YAML, evidence screenshots stay in the browser, and a recorded guide can be shared as one YAML file.

## Install in your application

```bash
npm install 4lothru
```

`npm install 4lothru` installs the latest published version. To upgrade an existing project whose `package.json` still has an older `^0.x` range, run `npm install 4lothru@latest`. To install a specific version, use `npm install 4lothru@<version>`.

Newer npm versions block dependency install scripts by default and warn that `4lothru`'s `postinstall` was skipped. Run either `npm install-scripts approve 4lothru && npm rebuild 4lothru`, or run `npx 4lothru init --yes` once. `4lothru init` performs the full setup even when scripts are blocked and adds `"allowScripts": { "4lothru": true }` to `package.json` so future upgrades run the hook automatically.

Setup automatically adds `Trail.init()` to detected app entry files, adds the public `/4lothru` route to Angular route tables, publishes built guides from `dist/` into `public/guides/`, and clears stale Vite/Angular dev-server caches. Restart a dev server that was already running during install so it picks up the new package version.

In an interactive terminal the install may offer to run `4lothru init` (config + optional nightly health workflow). In CI/non-interactive installs run it manually:

```bash
npx 4lothru init
```

Initialize the SDK once in your app's browser entry point:

```ts
import { Trail } from "4lothru";

void Trail.init();
```

### React

In `src/main.tsx` (Vite) or `src/index.tsx` (Create React App):

```tsx
import { Trail } from "4lothru";
import { createRoot } from "react-dom/client";
import App from "./App";

void Trail.init();

createRoot(document.getElementById("root")!).render(<App />);
```

### Angular

In `src/main.ts`:

```ts
import { Trail } from "4lothru";
import { bootstrapApplication } from "@angular/platform-browser";
import { AppComponent } from "./app/app.component";

void Trail.init();

bootstrapApplication(AppComponent);
```

The installer adds a public top-level `/4lothru` route to Angular route tables so wildcard or auth fallback routes do not redirect the viewer. The Angular dev server serves the app shell for `/4lothru`, so you can open `http://localhost:4200/4lothru`. For custom router files, add:

```ts
{
  path: '4lothru',
  pathMatch: 'full',
  children: [],
},
```

### Vue / Vite / Svelte

Call `void Trail.init();` in your browser entry file (`src/main.ts`) before mounting your app.

### Next.js and SSR frameworks

Initialize in a client-only effect:

```tsx
"use client";

import { useEffect } from "react";

export default function FourLothruInit() {
  useEffect(() => {
    void import("4lothru").then(({ Trail }) => Trail.init());
  }, []);
  return null;
}
```

Add it to your root layout and configure a rewrite so `/4lothru` serves the app shell:

```js
// next.config.js
module.exports = {
  async rewrites() {
    return [{ source: "/4lothru", destination: "/" }];
  },
};
```

### Serve the built guides

`4lothru build` writes `dist/index.json` and `dist/releases/` and automatically syncs them into `public/guides/` so the app serves them at `/guides`. Installing or upgrading the package also syncs existing built guides from `dist/` into `public/guides/`.

```bash
npx 4lothru validate
npx 4lothru build
```

For Angular apps using `src/assets`, copy to `src/assets/guides` and use `Trail.init({ guideBaseUrl: "/assets/guides" })`.

The built-in catalog is then available at:

```text
http://localhost:4200/4lothru
https://staging.example.com/4lothru
```

Each environment reads `<its own origin>/guides/index.json`. The host must serve the app HTML for `/4lothru` (SPA history fallback; add a catch-all route or rewrite for plain Node/static servers).

## Quick start

```bash
pnpm install
pnpm dev
```

Open:

- Viewer: http://localhost:5173
- Demo app: http://localhost:3001

Pick a release and guide, click **Start Test**, and follow the steps inside the app.

### Built-in `/4lothru` viewer

When the SDK is initialized with `Trail.init()`, opening the application at `/4lothru` renders the built-in viewer using that environment's own `/guides/index.json`:

```text
http://localhost:3001/4lothru
https://staging.example.com/4lothru
```

The built-in viewer includes the local viewer actions: create/rename/delete releases, record a guide against the app, import/validate/download YAML guides, connect a repo folder to save recorded/imported/edited guides directly to `guides/releases/<release>/<id>.yaml`, inspect/rename/delete evidence runs and screenshots, and open release/guide detail pages. Guide and evidence data are stored in the browser (localStorage/IndexedDB), so no separate viewer server is required. Installing/initializing wraps the app's `dev` or `start` script with `4lothru dev`, which starts the app together with the local file and short-link API (`http://127.0.0.1:4317`); `Trail.init()` and the embedded viewer auto-detect it for short evidence links and fall back to compact self-contained links when it is unavailable. Connecting a repo folder uses the browser File System Access API in Chromium browsers; in browsers without directory-picker support, run `npx 4lothru api` and click **Connect repo folder** to use the local file API, or use **Download YAML** + `npx 4lothru import <file>`.

Each guide links to its start URL on the current app (or the guide's configured URL) with `?trail=&release=` added, so guide-running starts immediately. The viewer path can be changed or disabled:

```ts
Trail.init({ viewerPath: "/guides-ui" }); // custom path
Trail.init({ viewerPath: false });        // disable the built-in viewer
```

The app's server must serve the app HTML for `/4lothru` (SPA history fallback). Deploy the built guide assets under `/guides`, or pass `guideBaseUrl` to `Trail.init()`.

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

- **Option A:** install the SDK. The install automatically adds `import { Trail } from "4lothru";` and `void Trail.init();` to your app’s entry file for React (Vite/CRA) and Angular:
  ```bash
  npm install 4lothru
  ```
  If your entry file is not detected automatically, add those two lines to it yourself.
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

When a guide runs from the viewer, every completed step captures a screenshot automatically. Captured screenshots include a red arrow, dashed target outline, and action/value label (for example `Input: 1000` or `Click here`) pointing at the step target; this annotation is added only to the evidence image, not the live application. The last step is also captured when you exit after completing it, even if you press Exit instead of Finish. The final completion screen — the one with the **Exit** button shown just after a run — is captured as a separate completion screenshot, including the guide panel and an arrow pointing at Exit. A large green checkmark is drawn in the center when every step passed, or a large red X when the run failed.

- View evidence on the guide page or at `/evidence`.
- Each guide page lists every recorded run, with its status, timestamp, step count, screenshot count, and a link to that run’s evidence. Locally shared runs are included alongside browser-local runs. Runs can be renamed or deleted with their evidence from the guide page, evidence page, or shared evidence page.
- Each run is grouped by guide/feature and includes the linked ticket.
- Attach or change a ticket link directly in the viewer.
- View/download screenshots, copy an evidence link, download a self-contained HTML report, or export/import JSON evidence bundles.
- Click **Share all runs** to write every displayed run to `evidence/<release>/<guideId>/<runId>.json` and copy a short `/s/<id>` link when the local short-link service is running (start your app through `4lothru dev` or run `npx 4lothru api`). Without that service, the link falls back to a compact self-contained `/shared-evidence/...#evidence=...` link that works without a backend. Use **Share run** on a single run for a one-run link. From the standalone viewer server, links use `/shared-evidence/...` and require that server or a deployment containing the exported `shared-evidence/` files. Set `FOUR_LOTHRU_SHARED_EVIDENCE_DIR` to use another folder.

## Manage guides and releases

- Click **Create release** on the releases page to create a new release folder under `guides/releases/` (empty releases stay visible in the viewer).
- Open a guide and click **Delete guide** to remove a locally imported guide from the browser library or delete a catalog guide's YAML file from `guides/releases/` through the local viewer server.
- Click **Rename release** on the releases list or a release page to rename a release in the browser library and in the catalog's YAML files (including `supersededBy` references).
- Click **Delete release** on a release page to remove the release folder and its guides (plus any locally imported guides for that release).

Evidence is stored locally in the browser (IndexedDB), and completed runs are also written to the viewer’s local `evidence/` folder so copied run/guide evidence links keep working in a private window or another browser. Nothing is uploaded to a cloud service. Shared and private-window links depend on the viewer server or exported `shared-evidence/` files being available.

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
