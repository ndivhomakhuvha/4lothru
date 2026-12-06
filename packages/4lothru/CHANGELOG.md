# 4lothru

## 0.2.1

### Patch Changes

- 68e4372: Guides now survive login redirects and page refreshes, and run history works out of the box:

  - Remember the active guide in `sessionStorage` and resume it when an SSO/OAuth redirect drops `?trail=&release=` (`Trail.init({ resume: false })` opts out).
  - After a refresh, resume at the nearest earlier step that is still on screen instead of failing with "Target Not Found"; the error panel also offers **Start over**.
  - Default run reporting to the viewer's `/api` on localhost so runs and screenshots are recorded, and always return to the viewer when the tester clicks **Exit** (run detail when available, otherwise the guide page). Pressing **Escape** closes the guide in place so the tester stays on the application page.
  - Capture screenshots with `html2canvas-pro`, which supports modern CSS colour functions such as `color()` and `color-mix()` that the previous library rejected.

## 0.2.0

### Minor Changes

- 8651448: Add browser guide recording, screenshot-backed run history, release-aware guide
  navigation, and improved CLI/package documentation.
- 639b829: Bundle the SDK and CLI so users install only the `4lothru` package.
