---
"4lothru": patch
---

Fix completed guides being recorded as failed when the final step's screenshot was still being captured. Step events are now sent in order, so the run is marked passed once every step has been recorded.
