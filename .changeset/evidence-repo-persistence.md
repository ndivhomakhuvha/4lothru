---
"4lothru": minor
---

Completed evidence runs now save to `evidence/<release>/<guideId>/<runId>.json` for the built-in `/4lothru` viewer through a connected repo folder or the local `4lothru api` server, matching the standalone viewer. Existing browser-local runs are backfilled on the guide/evidence pages, renames and deletes sync to disk, the exit flow returns to the guide evidence page (`/4lothru/g/<release>/<guideId>/evidence`), and the Evidence page shows the exact evidence file path/location.
