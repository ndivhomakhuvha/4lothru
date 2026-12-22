---
"4lothru": patch
---

Sharing evidence from the built-in `/4lothru` viewer now uses the local `4lothru api` server instead of the standalone Vite viewer endpoint, so **Share run** / **Share all runs** work on local `browz` without a 404. Copied links use the `/4lothru/shared-evidence/...` viewer route, and the local API can read shared evidence collections and individual runs back. Renaming/deleting evidence also syncs through the API.
