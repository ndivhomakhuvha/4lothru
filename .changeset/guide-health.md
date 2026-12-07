---
"4lothru": minor
---

Add a guided `4lothru init` setup (also offered by the package postinstall hook in interactive terminals) that writes `4lothru.config.json`, optionally adds a `guides:check` script and `@playwright/test`, and can generate a nightly GitHub Actions health scan. Add `4lothru check` to run every guide against any environment in a real browser, and `4lothru publish` to push resolved guides into a hosted workspace. The SDK can carry a workspace API key (`runApiKey` or `?key=`) and a hosted API URL so run history can be reported to a multi-tenant service. Guides can now carry lifecycle metadata (`status: active | superseded | archived`, plus `supersededBy`) so the catalog and viewer point testers at the replacement guide. `4lothru validate` warns when a step targets only a raw CSS selector, and `--strict` turns those maintenance warnings into failures. The viewer also shows each guide's last run status, pass rate, and last failed step from the run API.
