---
"4lothru": minor
---

Installing or initializing `4lothru` now configures SPA routing for the built-in `/4lothru` viewer (including Angular wildcard/auth routes), publishes built guides into `public/guides` automatically, and clears stale Vite/Angular dev-server prebundle caches. `4lothru init` adds an `allowScripts` approval for `4lothru` so newer npm versions that block dependency lifecycle scripts by default run the setup hook on future installs/upgrades. The install and build documentation covers installing the latest release, upgrading with `@latest`, pinning a specific version with `@<version>`, and running `npm install-scripts approve 4lothru` / `npx 4lothru init --yes` when npm blocks the postinstall script.
