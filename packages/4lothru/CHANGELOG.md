# 4lothru

## 0.6.0

### Minor Changes

- 6bded25: The built-in `/4lothru` viewer now exposes the full local viewer experience on the application's own origin: create, rename, and delete releases; record guides against the application; import, validate, edit, and download YAML guides; inspect evidence runs and screenshots; and manage the browser-local guide and evidence library without a separate viewer server.
- 6bded25: Installing or initializing `4lothru` now configures SPA routing for the built-in `/4lothru` viewer (including Angular wildcard/auth routes), publishes built guides into `public/guides` automatically, and clears stale Vite/Angular dev-server prebundle caches. `4lothru init` adds an `allowScripts` approval for `4lothru` so newer npm versions that block dependency lifecycle scripts by default run the setup hook on future installs/upgrades. The install and build documentation covers installing the latest release, upgrading with `@latest`, pinning a specific version with `@<version>`, and running `npm install-scripts approve 4lothru` / `npx 4lothru init --yes` when npm blocks the postinstall script.

## 0.5.2

### Patch Changes

- 5827e1f: Completed run evidence is now persisted locally and older browser-local runs are backfilled, so copied guide and single-run evidence links keep working in a private window or another browser. The viewer can also create, rename, and delete releases and delete guides, and shared evidence links accept single-run payloads.

## 0.5.1

### Patch Changes

- db87f06: Restore the published README installation guides for React, Angular, Vue/Vite/Svelte, Next.js/SSR, and plain Node/Express apps, along with the built-in `/4lothru` guide catalog documentation and requirements.

## 0.5.0

### Minor Changes

- 12679cd: Installing `4lothru` now automatically adds `import { Trail } from "4lothru";` and `void Trail.init();` to the application entry file for React (Vite and Create React App) and Angular projects, so the SDK no longer needs to be wired in manually.
- f08cd5c: Add a built-in `/4lothru` guide catalog route to `Trail.init()`. The catalog loads guides from the current environment's `/guides/index.json` and links directly into each guide, with configurable `viewerPath` (or `false` to disable).
- 12679cd: Evidence runs now include a final completion screenshot of the screen shown just after a run, with the guide panel and an arrow pointing at the Exit button. Passed runs show a large green checkmark in the center, while failed runs show a large red X. The screenshot is captured when the run completes or when the tester exits, and is displayed in the viewer, shared evidence pages, downloaded reports, and JSON bundles.
- 12679cd: Evidence screenshots now include a red arrow, target outline, and action/value label (such as `Input: 1000` or `Click here`) pointing at the guided element, drawn only on the captured screenshot. Screenshot capture is sequenced before advancing steps so later steps or app state cannot overwrite earlier evidence, and exiting after completing the final step now captures that last screenshot and marks the run passed.
- 12679cd: Add local shareable evidence links, per-guide run history, and run management. Guide pages now list every recorded run with its evidence link, and locally shared runs are merged into guide health and evidence views. Runs can be renamed or deleted together with their evidence from the guide page, evidence page, or shared evidence page. Evidence runs can be written to `evidence/<release>/<guideId>/<runId>.json` and opened through `/shared-evidence/...` viewer routes, so all runs for a guide and their screenshots can be shared with anyone who can reach the local viewer server or a static deployment containing the shared files.

## 0.4.0

### Minor Changes

- ca261d1: Remove the cloud/database/billing product surfaces and focus on local interactive guides: recorded YAML guides can be shared and imported, per-step screenshots are saved locally as feature evidence with ticket links and downloadable HTML/JSON reports, and targets self-heal when the application UI changes.

## 0.3.0

### Minor Changes

- 53f2f66: Input and select steps now complete when the field holds any value its own constraints accept (`required`, `pattern`, `type`, `min`/`max`, or custom validity) instead of requiring an exact match with the guide's sample `value`. Add `exactValue: true` to a step when a test needs to observe one specific entry. Invalid values still keep the step incomplete, and `autoAdvance` waits for the field's `change` event so typing is not cut short.
- 53f2f66: Add a guided `4lothru init` setup (also offered by the package postinstall hook in interactive terminals) that writes `4lothru.config.json`, optionally adds a `guides:check` script and `@playwright/test`, and can generate a nightly GitHub Actions health scan. Add `4lothru check` to run every guide against any environment in a real browser, and `4lothru publish` to push resolved guides into a hosted workspace. The SDK can carry a workspace API key (`runApiKey` or `?key=`) and a hosted API URL so run history can be reported to a multi-tenant service. Guides can now carry lifecycle metadata (`status: active | superseded | archived`, plus `supersededBy`) so the catalog and viewer point testers at the replacement guide. `4lothru validate` warns when a step targets only a raw CSS selector, and `--strict` turns those maintenance warnings into failures. The viewer also shows each guide's last run status, pass rate, and last failed step from the run API.

### Patch Changes

- 53f2f66: Fix completed guides being recorded as failed when the final step's screenshot was still being captured. Step events are now sent in order, so the run is marked passed once every step has been recorded.

## 0.2.1

### Patch Changes

- 68e4372: Guides now survive login redirects and page refreshes, and run history works out of the box:

  - Remember the active guide in `sessionStorage` and resume it when an SSO/OAuth redirect drops `?trail=&release=` (`Trail.init({ resume: false })` opts out).
  - After a refresh, resume at the nearest earlier step that is still on screen instead of failing with "Target Not Found"; the error panel also offers **Start over**.
  - Default run reporting to the viewer's `/api` on localhost so runs and screenshots are recorded, and always return to the viewer when the tester clicks **Exit** (run detail when available, otherwise the guide page). Pressing **Escape** closes the guide in place so the tester stays on the application page.
  - Capture screenshots with `html2canvas-pro`, which supports modern CSS colour functions such as `color()` and `color-mix()` that the previous library rejected.

## 0.2.0

### Minor Changes

- 8651448: Add browser guide recording, screenshot-backed run history, release-aware guide
  navigation, and improved CLI/package documentation.
- 639b829: Bundle the SDK and CLI so users install only the `4lothru` package.
