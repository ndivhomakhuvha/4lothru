---
"4lothru": minor
---

Deployed built-in `/4lothru` viewers are now read-only: creating/renaming/deleting releases or guides, recording, importing/editing guides, connecting repo folders, and sharing/importing evidence are disabled outside local development, while viewing releases/guides, running tests, and inspecting browser-local evidence remain available. Running a guide from a deployed environment now rewrites the guide's recorded start URL to the current environment origin while preserving its path/query/hash, so `test.com/4lothru` runs against `test.com` instead of `localhost`.
