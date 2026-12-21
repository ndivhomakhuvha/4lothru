---
"4lothru": minor
---

Add local shareable evidence links, per-guide run history, and run management. Guide pages now list every recorded run with its evidence link, and locally shared runs are merged into guide health and evidence views. Runs can be renamed or deleted together with their evidence from the guide page, evidence page, or shared evidence page. Evidence runs can be written to `evidence/<release>/<guideId>/<runId>.json` and opened through `/shared-evidence/...` viewer routes, so all runs for a guide and their screenshots can be shared with anyone who can reach the local viewer server or a static deployment containing the shared files.
