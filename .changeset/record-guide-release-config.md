---
"4lothru": patch
---

The **Record a guide** form now chooses the release from a dropdown of existing releases instead of defaulting to a hard-coded release name. Recording is disabled and the form links back to create a release first when no releases exist. The application name and default start URL are now loaded from `4lothru.config.json`, which setup/build copies to `public/4lothru.config.json` for the built-in viewer and the dev server also serves directly.
