---
"4lothru": minor
---

Add a local short-link service to the 4lothru API and auto-start it with the app dev server via `4lothru dev` (existing `dev`/`start` scripts are wrapped automatically during setup). `Trail.init()` and the built-in `/4lothru` viewer detect the service, return short `/s/<id>` evidence links when available, and fall back to compact self-contained links when it is not running. Short links are stored under `.4lothru/short-links/`.
