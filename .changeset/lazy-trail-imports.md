---
"4lothru": patch
---

Stop adding a redundant static `Trail` import during install when an entry file already initializes Trail lazily through a dynamic `import("4lothru")`.
