/**
 * The standalone viewer and the SDK's built-in viewer share the same browser
 * evidence store (IndexedDB database `4lothru-evidence`, with an in-memory
 * fallback for environments where IndexedDB is unavailable).
 */
export * from "../../../packages/sdk/src/evidence-store.js";
