---
"4lothru": patch
---

Fix screenshot annotation and completion badge placement on HiDPI displays. `html2canvas` leaves its devicePixelRatio scale transform on the canvas context, so the arrow/outline and pass/fail mark were being scaled twice and landed in the wrong place or off-canvas. Annotation drawing now resets the canvas transform to identity before drawing.
