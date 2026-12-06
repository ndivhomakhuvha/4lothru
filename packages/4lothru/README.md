# 4lothru

Create interactive, step-by-step browser testing guides that run directly
inside your application. `4lothru` combines a framework-independent TypeScript
SDK with a CLI for validating and building guide files.

## Install

```bash
npm install 4lothru
```

Initialize the browser SDK once at app startup:

```ts
import { Trail } from "4lothru";

Trail.init();
```

The SDK is inactive unless the application was opened with a guide, so normal
application usage is unaffected.

## CLI

```bash
npx 4lothru validate
npx 4lothru build
npx 4lothru preview
```

Guides are committed as YAML and can target accessible labels, roles, text,
test IDs, or CSS selectors. The CLI validates the guide contract and produces
the JSON assets consumed by the browser SDK.

See the [full documentation](https://github.com/ndivhomakhuvha/4lothru#readme)
for guide syntax, reusable scenarios, deployment, and release workflows.
