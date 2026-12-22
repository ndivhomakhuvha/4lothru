---
"4lothru": minor
---

Add `4lothru api` (and a `guides:api` npm script from `4lothru init`), a local-only HTTP file API on `http://127.0.0.1:4317` for the built-in `/4lothru` viewer. Browsers without the File System Access directory picker (Firefox/Safari) can now still connect and save recorded, imported, edited, renamed, and deleted guides/releases into `guides/releases/` instead of falling back to manual YAML downloads.
