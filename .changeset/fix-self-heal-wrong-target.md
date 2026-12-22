---
"4lothru": patch
---

Self-healing no longer matches unrelated controls (such as a profile button in the page header) while a guide's real target is still loading. Fuzzy matches must now share a meaningful test id, label, name, or text with the declared target, and previously learned targets that no longer resemble the declared target are ignored.
