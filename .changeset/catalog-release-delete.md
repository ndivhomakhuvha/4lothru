---
"4lothru": patch
---

Deleting a release or guide from the built-in `/4lothru` viewer now actually removes it from the visible catalog (including deployed catalog entries) and persists the deletion in browser storage, rather than showing a success message while the entry reappears after refresh. When a repo folder is connected, deleting a release/guide also removes the YAML folder/file under `guides/releases/`.
