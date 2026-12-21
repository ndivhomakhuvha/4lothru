---
"4lothru": minor
---

The built-in `/4lothru` viewer can now connect to a repo guide folder (project root, `guides/`, or `guides/releases/`) using the browser File System Access API and save recorded, imported, and edited guides directly as YAML under `guides/releases/<release>/<id>.yaml`. Existing browser-library guides are synced when the folder is connected, and guide/release deletions remove the matching files/folders. Browsers without directory-picker support keep the browser library + Download YAML / `npx 4lothru import` fallback.
