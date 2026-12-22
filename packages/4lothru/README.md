# 4lothru

Interactive application guides with a small browser SDK and CLI. No database, backend, or billing.

Guides are YAML files that run inside your application. Testers can launch a guide from your app, get step-by-step guidance, self-heal broken targets, and capture per-step evidence screenshots locally in the browser.

## Install

```bash
npm install 4lothru
```

`npm install 4lothru` installs the latest published version. To upgrade an existing project whose `package.json` still has an older `^0.x` range, run:

```bash
npm install 4lothru@latest
```

To install a specific version, use `npm install 4lothru@<version>` (for example `npm install 4lothru@0.5.2`).

Newer npm versions block dependency install scripts by default and show a warning that `4lothru`'s `postinstall` was not run. Either approve the single package and rebuild it, or run setup once explicitly:

```bash
npm install-scripts approve 4lothru
npm rebuild 4lothru
# or run setup directly:
npx 4lothru init --yes
```

`npx 4lothru init` performs all automatic setup even when install scripts are blocked and records `"allowScripts": { "4lothru": true }` in `package.json` so future installs/upgrades run the hook automatically.

The install/init step automatically configures the app:

- adds `import { Trail } from "4lothru";` and `void Trail.init();` to your app’s entry file — `src/main.tsx` for Vite React, `src/index.tsx` for Create React App, and `src/main.ts` for Angular;
- adds a public `/4lothru` route to Angular route tables so wildcard or auth fallback routes do not redirect the viewer;
- publishes any existing built guides from `dist/` into `public/guides/` so `/guides/index.json` is served immediately;
- clears stale Vite/Angular dev-server dependency caches. Restart a dev server that was already running during install so it loads the new package version.

```ts
import { Trail } from "4lothru";

void Trail.init();
```

If your entry file or Angular route table is not detected automatically, add the lines/route yourself.

In an interactive terminal, the install can also offer to run `4lothru init` to create a config and a nightly guide-health workflow. In CI or non-interactive installs it skips the prompts; run setup later explicitly:

```bash
npx 4lothru init
```

Optional for `npx 4lothru check` and the nightly health workflow:

```bash
npm install --save-dev @playwright/test
npx playwright install chromium
```

## Initialize your app

Add `Trail.init()` once in your application's browser entry point:

```ts
import { Trail } from "4lothru";

void Trail.init();
```

`Trail.init()` is inactive unless a guide or recording session is requested. It also enables the built-in guide catalog at `/4lothru` on your app's own origin.

### React

In `src/main.tsx` (Vite) or `src/index.tsx` (Create React App), initialize before or alongside rendering:

```tsx
import { Trail } from "4lothru";
import { createRoot } from "react-dom/client";
import App from "./App";

void Trail.init();

createRoot(document.getElementById("root")!).render(<App />);
```

Calling `Trail.init()` at module scope runs once even if React Strict Mode renders components twice.

### Angular

In `src/main.ts`, initialize before bootstrapping:

```ts
import { Trail } from "4lothru";
import { bootstrapApplication } from "@angular/platform-browser";
import { AppComponent } from "./app/app.component";

void Trail.init();

bootstrapApplication(AppComponent);
```

For older NgModule apps, call `void Trail.init();` before `platformBrowserDynamic().bootstrapModule(AppModule)`.

Angular's dev server serves `index.html` for `/4lothru`, so this works on the default port:

```text
http://localhost:4200/4lothru
```

The installer adds a public top-level route for `/4lothru` before existing routes, so wildcard (`**`) or authenticated fallback routes do not swallow the viewer URL. If your routes live in a custom file or router configuration, add the route manually:

```ts
{
  path: '4lothru',
  pathMatch: 'full',
  children: [],
},
```

### Vue / Vite / Svelte

In `src/main.ts`:

```ts
import { Trail } from "4lothru";

void Trail.init();
```

Then mount your app normally.

### Next.js and SSR frameworks

Initialize only in the browser, for example with a client component in your root layout:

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

For the `/4lothru` URL to reach that client app, configure a rewrite/catch-all so the app shell is served there instead of a 404. In `next.config.js`:

```js
module.exports = {
  async rewrites() {
    return [{ source: "/4lothru", destination: "/" }];
  },
};
```

### Plain Node / Express apps

`Trail.init()` runs in the browser and needs the app HTML to load at `/4lothru`. Add an explicit route when your server does not already fall back unknown paths to the SPA shell:

```js
app.get("/4lothru", (_req, res) => {
  res.sendFile(path.join(__dirname, "dist/index.html"));
});
```

## Built-in `/4lothru` guide viewer

Once `Trail.init()` is called, open your own application URL with `/4lothru`:

```text
http://localhost:4200/4lothru
http://localhost:3001/4lothru
https://staging.example.com/4lothru
```

Instead of opening a separate viewer on another port, the SDK renders the built-in viewer at that origin. It loads the deployed catalog from:

```text
<current-origin>/guides/index.json
```

The built-in viewer also includes the local viewer actions:

- **Create release** / **Rename release** / **Delete release** — manage releases in the browser library (and best-effort sync with a local viewer server when present).
- **Record a guide** — opens your application with the recorder query parameters, captures steps from a popup, and saves the guide to the browser library.
- **Import YAML** — paste or import a guide, validate it, save it locally, or download YAML.
- **Connect repo folder** — pick your project root (or `guides/` / `guides/releases/`) once using the browser File System Access API. New, recorded, imported, edited, and already-saved browser-library guides are then written as YAML under `guides/releases/<release>/<id>.yaml` automatically. Deleting a guide/release removes the corresponding file/folder too.
- **Evidence** — inspect locally saved runs and screenshots, rename/delete runs, and download JSON or an HTML report.
- **Open release** — inspect a release, its guides, guide details, tickets, and run history before running a guide.

Everything works from the app's own origin with browser-local storage; no separate viewer server or database is required. The local `4lothru dev` command starts your app dev server together with a local file and short-link API on `http://127.0.0.1:4317` (installing/initializing wraps your existing `dev` or `start` script to use it automatically):

```bash
npx 4lothru dev -- npm run dev
```

`Trail.init()` and the built-in viewer detect the local service automatically, create short evidence links such as `/4lothru/s/<id>`, and fall back to compact self-contained links when it is not running. The service stores short links under `.4lothru/short-links/`. For deployed apps, set `shortLinkApiBaseUrl` in `4lothru.config.json` to a service that implements `POST /__4lothru/short-links` and `GET /__4lothru/short-links/<id>`. You can also start just the local service in another terminal:

```bash
npx 4lothru api
```

Then click **Connect repo folder** in `/4lothru`; the viewer saves recorded/imported/edited guides and release folders into `guides/releases/` through that local-only API (`http://127.0.0.1:4317`). You can also use **Download YAML** + `npx 4lothru import <file>`.

Each guide links to its start URL with `?trail=<guideId>&release=<release>` added, so clicking a guide starts it in the application. Because the catalog is relative to the current origin, each environment shows the guides deployed with that environment.

Customize the catalog path or disable it:

```ts
Trail.init({ viewerPath: "/guides-ui" }); // custom path
Trail.init({ viewerPath: false });         // disable the built-in catalog
```

Point at guides hosted elsewhere:

```ts
Trail.init({ guideBaseUrl: "/assets/guides" });
```

### Requirements

1. **Your app server must serve the app HTML for `/4lothru`.** Most SPA dev servers (Vite, Angular CLI, Create React App) do this automatically. For production static hosting, configure a history fallback, for example with Nginx:

   ```nginx
   location / {
     try_files $uri $uri/ /index.html;
   }
   ```

2. **The built guides must be reachable at the configured guide base URL** (default `/guides/index.json` and `/guides/releases/<release>/<id>.json`). Build them with:

   ```bash
   npx 4lothru validate
   npx 4lothru build
   ```

   `4lothru build` writes `dist/index.json` and `dist/releases/` and automatically syncs them into `public/guides/` for your app to serve at `/guides`. Installing or upgrading the package also syncs any existing `dist/` guide output into `public/guides/`.

   For Angular projects that serve static files from `src/assets`, copy to `src/assets/guides` and initialize with `Trail.init({ guideBaseUrl: "/assets/guides" })`.

## Record a guide

Open the built-in viewer at `/4lothru` (or the standalone viewer's **Record a guide** page), enter your app URL, open the app, and perform the feature steps. The floating recorder bar lets you pause/resume, undo steps, and save the guide as YAML in the viewer's browser library.

If the app does not load the SDK yet, copy the recorder script from the viewer and paste it in the app tab's DevTools console (or use the bookmarklet).

You can also start recording directly from your app's bundle with `Trail.startRecording(...)`.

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

To share evidence with someone else from the local viewer, use **Share all runs** (or **Share run** for one run). It writes runs to `evidence/<release>/<guideId>/<runId>.json` and copies a short `/s/<id>` link when the local short-link service is running (the link resolves while `4lothru dev` / `4lothru api` is running on that machine). Without the local service, including on deployed static environments, it falls back to a self-contained `/shared-evidence/...#evidence=...` link that renders all shared runs and screenshots without a backend. From the standalone viewer server, links use `/shared-evidence/...` and require that server or the exported `shared-evidence/` files to be available. Use `FOUR_LOTHRU_SHARED_EVIDENCE_DIR` to change the shared evidence folder. The plain `/g/<release>/<guideId>/evidence` page is browser-local and does not include runs from other browsers until they are shared or imported.

## CLI

```bash
npx 4lothru validate
npx 4lothru build
npx 4lothru import <file.yaml>
npx 4lothru check --base-url https://staging.example.com
npx 4lothru init
npx 4lothru dev -- npm run dev
npx 4lothru api
npx 4lothru preview
```

See the [full documentation](https://github.com/ndivhomakhuvha/4lothru#readme).
