# 4lothru

Interactive application guides with a small browser SDK and CLI. No database, backend, or billing.

Guides are YAML files that run inside your application. Testers can launch a guide from your app, get step-by-step guidance, self-heal broken targets, and capture per-step evidence screenshots locally in the browser.

## Install

```bash
npm install 4lothru
```

The install automatically adds `import { Trail } from "4lothru";` and `void Trail.init();` to your app’s entry file — `src/main.tsx` for Vite React, `src/index.tsx` for Create React App, and `src/main.ts` for Angular:

```ts
import { Trail } from "4lothru";

void Trail.init();
```

If your entry file is not detected automatically, add those lines yourself.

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

## Built-in `/4lothru` guide catalog

Once `Trail.init()` is called, open your own application URL with `/4lothru`:

```text
http://localhost:4200/4lothru
http://localhost:3001/4lothru
https://staging.example.com/4lothru
```

Instead of opening a separate viewer on another port, the SDK renders a full-screen guide catalog at that origin. It loads the catalog from:

```text
<current-origin>/guides/index.json
```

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

   `4lothru build` writes `dist/index.json` and `dist/releases/`. Copy those into the static/public folder your app serves at `/guides`, for example:

   ```bash
   mkdir -p public/guides
   cp -R dist/index.json dist/releases public/guides/
   ```

   For Angular projects that serve static files from `src/assets`, copy to `src/assets/guides` and initialize with `Trail.init({ guideBaseUrl: "/assets/guides" })`.

## Record a guide

From the viewer's **Record a guide** page (`/record`), enter your app URL and perform the feature steps. The floating recorder bar lets you pause/resume, undo steps, and save the guide as YAML in the viewer's browser library.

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
