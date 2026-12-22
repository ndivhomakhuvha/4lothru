---
"4lothru": patch
---

Tightened self-healing further so role/name targets compare against the control's accessible name (`aria-label` first, not its visible username/text), require a stronger primary match, and ignore legacy learned targets stored by older versions. This prevents targets like "Open farm" from ever being matched to a header profile button or other farm-related controls while the real button is loading.
