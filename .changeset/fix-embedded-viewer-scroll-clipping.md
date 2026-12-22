---
"4lothru": patch
---

Fix the built-in `/4lothru` viewer clipping the top of long pages (such as the Evidence page) inside the host application. The embedded viewer host no longer vertically centers overflowing flex content in a fixed-height scroll container; pages start at the top and scroll normally while still centering on short screens.
