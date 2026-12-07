---
"4lothru": minor
---

Input and select steps now complete when the field holds any value its own constraints accept (`required`, `pattern`, `type`, `min`/`max`, or custom validity) instead of requiring an exact match with the guide's sample `value`. Add `exactValue: true` to a step when a test needs to observe one specific entry. Invalid values still keep the step incomplete, and `autoAdvance` waits for the field's `change` event so typing is not cut short.
