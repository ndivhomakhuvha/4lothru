---
"4lothru": patch
---

Recorder click capture now uses the event's composed path and records clicks on nested SVG icons, elements inside custom `role="button"` components, and other non-semantic click targets instead of silently dropping them. Listeners use window capture so clicks are captured before app handlers can stop propagation, while recorder toolbar controls and form-control focus clicks remain ignored.
