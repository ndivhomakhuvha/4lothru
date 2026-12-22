/**
 * The standalone viewer and the SDK's built-in viewer share one browser
 * library (same localStorage keys and same in-memory fallback), so guides
 * imported, renamed, or deleted in one viewer are visible in the other.
 */
export * from "../../../packages/sdk/src/viewer-library.js";
