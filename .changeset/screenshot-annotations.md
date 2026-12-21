---
"4lothru": minor
---

Evidence screenshots now include a red arrow, target outline, and action/value label (such as `Input: 1000` or `Click here`) pointing at the guided element, drawn only on the captured screenshot. Screenshot capture is sequenced before advancing steps so later steps or app state cannot overwrite earlier evidence, and exiting after completing the final step now captures that last screenshot and marks the run passed.
