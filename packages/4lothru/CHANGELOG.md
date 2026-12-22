# 4lothru

## 0.15.0

### Minor Changes

- 2ceb93b: Add a `/license` page in the viewer for purchasing an annual commercial license through the configured Paystack-backed license API.

## 0.14.0

### Minor Changes

- 0ed9c02: Group guides into features between releases and scenarios, so one feature can contain multiple guide scenarios.

## 0.13.0

### Minor Changes

- 7dfac8a: Support a configured `shortLinkApiBaseUrl` in `4lothru.config.json` so deployed apps can create and resolve short evidence links through a remote service.

## 0.12.2

### Patch Changes

- 8aa6263: Shrink self-contained evidence share links further by stepping down to smaller WebP previews until the encoded payload fits within a 5,000-character budget.

## 0.12.1

### Patch Changes

- c13fa07: Stop adding a redundant static `Trail` import during install when an entry file already initializes Trail lazily through a dynamic `import("4lothru")`.

## 0.12.0

### Minor Changes

- 638c27a: Add a local short-link service to the 4lothru API and auto-start it with the app dev server via `4lothru dev` (existing `dev`/`start` scripts are wrapped automatically during setup). `Trail.init()` and the built-in `/4lothru` viewer detect the service, return short `/s/<id>` evidence links when available, and fall back to compact self-contained links when it is not running. Short links are stored under `.4lothru/short-links/`.

## 0.11.1

### Patch Changes

- 48244da: Self-contained evidence share links now re-encode screenshots as adaptive WebP previews sized to keep shared links compact, typically reducing link length by several times, while existing `#evidence=` links remain supported.

## 0.11.0

### Minor Changes

- 95292d4: Evidence sharing now works everywhere, including deployed `/4lothru` viewers. Share run / Share all runs create self-contained links that embed compressed evidence payload in the URL hash (and still write evidence files through the local API when available), so anyone who can open the app can view the shared run and save it to their own evidence. Recording/importing/editing guides remains restricted to local development.

## 0.10.1

### Patch Changes

- b1f25eb: Sharing evidence from the built-in `/4lothru` viewer now uses the local `4lothru api` server instead of the standalone Vite viewer endpoint, so **Share run** / **Share all runs** work on local `browz` without a 404. Copied links use the `/4lothru/shared-evidence/...` viewer route, and the local API can read shared evidence collections and individual runs back. Renaming/deleting evidence also syncs through the API.

## 0.10.0

### Minor Changes

- 656f210: Deployed built-in `/4lothru` viewers are now read-only: creating/renaming/deleting releases or guides, recording, importing/editing guides, connecting repo folders, and sharing/importing evidence are disabled outside local development, while viewing releases/guides, running tests, and inspecting browser-local evidence remain available. Running a guide from a deployed environment now rewrites the guide's recorded start URL to the current environment origin while preserving its path/query/hash, so `test.com/4lothru` runs against `test.com` instead of `localhost`.

## 0.9.1

### Patch Changes

- dbe1469: Fix the built-in `/4lothru` viewer clipping the top of long pages (such as the Evidence page) inside the host application. The embedded viewer host no longer vertically centers overflowing flex content in a fixed-height scroll container; pages start at the top and scroll normally while still centering on short screens.

## 0.9.0

### Minor Changes

- de3b573: Completed evidence runs now save to `evidence/<release>/<guideId>/<runId>.json` for the built-in `/4lothru` viewer through a connected repo folder or the local `4lothru api` server, matching the standalone viewer. Existing browser-local runs are backfilled on the guide/evidence pages, renames and deletes sync to disk, the exit flow returns to the guide evidence page (`/4lothru/g/<release>/<guideId>/evidence`), and the Evidence page shows the exact evidence file path/location.

## 0.8.3

### Patch Changes

- 4f44c30: Tightened self-healing further so role/name targets compare against the control's accessible name (`aria-label` first, not its visible username/text), require a stronger primary match, and ignore legacy learned targets stored by older versions. This prevents targets like "Open farm" from ever being matched to a header profile button or other farm-related controls while the real button is loading.

## 0.8.2

### Patch Changes

- 0ef56ff: Self-healing no longer matches unrelated controls (such as a profile button in the page header) while a guide's real target is still loading. Fuzzy matches must now share a meaningful test id, label, name, or text with the declared target, and previously learned targets that no longer resemble the declared target are ignored.

## 0.8.1

### Patch Changes

- 6d2de31: The **Record a guide** form now chooses the release from a dropdown of existing releases instead of defaulting to a hard-coded release name. Recording is disabled and the form links back to create a release first when no releases exist. The application name and default start URL are now loaded from `4lothru.config.json`, which setup/build copies to `public/4lothru.config.json` for the built-in viewer and the dev server also serves directly.

## 0.8.0

### Minor Changes

- c6cb631: The built-in `/4lothru` viewer now mounts the same React viewer application as the standalone viewer, so both look and behave identically. The embedded viewer keeps the 0.7.0 repo-folder/local-API guide saving and hidden-catalog deletion behavior while adding the standalone viewer's guide health badges, ticket editing, run history, and evidence reports/bundles.

## 0.7.0

### Minor Changes

- 26ffe8d: Add `4lothru api` (and a `guides:api` npm script from `4lothru init`), a local-only HTTP file API on `http://127.0.0.1:4317` for the built-in `/4lothru` viewer. Browsers without the File System Access directory picker (Firefox/Safari) can now still connect and save recorded, imported, edited, renamed, and deleted guides/releases into `guides/releases/` instead of falling back to manual YAML downloads.
- 26ffe8d: The built-in `/4lothru` viewer can now connect to a repo guide folder (project root, `guides/`, or `guides/releases/`) using the browser File System Access API and save recorded, imported, and edited guides directly as YAML under `guides/releases/<release>/<id>.yaml`. Existing browser-library guides are synced when the folder is connected, and guide/release deletions remove the matching files/folders. Browsers without directory-picker support keep the browser library + Download YAML / `npx 4lothru import` fallback.

### Patch Changes

- 26ffe8d: Deleting a release or guide from the built-in `/4lothru` viewer now actually removes it from the visible catalog (including deployed catalog entries) and persists the deletion in browser storage, rather than showing a success message while the entry reappears after refresh. When a repo folder is connected, deleting a release/guide also removes the YAML folder/file under `guides/releases/`.
- 26ffe8d: Fix the injected Angular `/4lothru` route so it satisfies Angular's route validation (`NG04014`) by including `children: []`, and automatically repair routes generated by earlier 4lothru versions that lacked a component/loadComponent/redirectTo/children/loadChildren property.
- 26ffe8d: Fix screenshot annotation and completion badge placement on HiDPI displays. `html2canvas` leaves its devicePixelRatio scale transform on the canvas context, so the arrow/outline and pass/fail mark were being scaled twice and landed in the wrong place or off-canvas. Annotation drawing now resets the canvas transform to identity before drawing.
- 26ffe8d: Improve scrolling during guides and in the built-in viewer. The guide overlay no longer locks page scrolling, so testers can scroll pages and nested scroll containers while a guide is active; the spotlight follows the target without transition lag, the instruction panel scrolls when content exceeds the viewport, and the viewer uses contained touch scrolling.
- 26ffe8d: Recorder click capture now uses the event's composed path and records clicks on nested SVG icons, elements inside custom `role="button"` components, and other non-semantic click targets instead of silently dropping them. Listeners use window capture so clicks are captured before app handlers can stop propagation, while recorder toolbar controls and form-control focus clicks remain ignored.
- 26ffe8d: The built-in `/4lothru` home screen now lists **Releases** (with their guide counts) instead of showing releases under a "Guides" heading, matching the release -> guide navigation model. Releases on the home screen and release page expose **Rename release** and **Delete release** controls directly; open a release to see and run its guides.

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
