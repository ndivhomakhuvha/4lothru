import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { ViewerShell } from "./App";
import { VIEWER_STYLES } from "./styles";
import { resetViewerAppConfigCache } from "./app-config";
import {
  configureViewerRuntime,
  normalizeGuideBaseUrl,
  resetViewerRuntime,
  setViewerReadyCallback,
} from "./runtime";

const STYLE_ID = "trail-viewer-embedded-styles";

export interface EmbeddedViewerOptions {
  guideBaseUrl?: string;
  viewerBasePath?: string;
  initialPath?: string;
  onReady?: () => void;
}

export interface EmbeddedViewerHandle {
  destroy(): void;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function scopeSelector(selector: string, scope: string): string {
  const trimmed = selector.trim();
  if (!trimmed) return trimmed;
  if (trimmed === "html" || trimmed === "body" || trimmed === ":root") return scope;
  if (trimmed.startsWith("html,") || trimmed.startsWith("body,")) return trimmed;
  if (trimmed === "*") return `${scope} *`;
  if (trimmed.startsWith("@")) return trimmed;
  return `${scope} ${trimmed}`;
}

/**
 * Prefixes every selector in a stylesheet with the SDK viewer host so the
 * embedded built-in viewer has the exact same look as the standalone app
 * without leaking `body`/`*` rules into the host application.
 */
export function scopeViewerCss(input: string, scope: string): string {
  const css = stripComments(input);
  let output = "";
  let index = 0;

  while (index < css.length) {
    while (index < css.length && /\s/.test(css[index] ?? "")) {
      output += css[index];
      index += 1;
    }
    if (index >= css.length) break;
    const open = css.indexOf("{", index);
    if (open === -1) {
      output += css.slice(index);
      break;
    }
    const prelude = css.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < css.length && depth > 0) {
      const char = css[cursor];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      cursor += 1;
    }
    const body = css.slice(open + 1, cursor - 1);

    if (prelude.startsWith("@media") || prelude.startsWith("@supports") || prelude.startsWith("@container")) {
      output += `${prelude} {${scopeViewerCss(body, scope)}}`;
    } else if (prelude.startsWith("@")) {
      output += `${prelude} {${body}}`;
    } else if (prelude === "html, body" || prelude === "html,\nbody") {
      output += `${scope} {${body}}`;
    } else {
      const selectors = prelude
        .split(",")
        .map((selector) => {
          const trimmed = selector.trim();
          if (trimmed === "html" || trimmed === "body" || trimmed === ":root") return scope;
          if (trimmed === "*") return `${scope} *`;
          return scopeSelector(trimmed, scope);
        })
        .join(", ");
      output += `${selectors} {${body}}`;
    }
    index = cursor;
  }
  return output;
}

export function mountEmbeddedViewer(
  host: HTMLElement,
  options: EmbeddedViewerOptions = {},
): EmbeddedViewerHandle {
  configureViewerRuntime({
    embedded: true,
    guideBaseUrl: normalizeGuideBaseUrl(options.guideBaseUrl),
    viewerBasePath: options.viewerBasePath ?? "",
  });
  setViewerReadyCallback(options.onReady ?? null);
  resetViewerAppConfigCache();

  const existing = document.getElementById(STYLE_ID);
  if (existing) existing.remove();
  const style = document.createElement("style");
  style.id = STYLE_ID;
  const scope = `#${host.id || "trail-viewer-root"}`;
  // The host is a fixed-height scroll container. Do not vertically center the
  // whole flex container: when a page (such as the evidence page) is taller
  // than the viewport, centered flex overflow pushes the top off-screen where
  // it cannot be scrolled back into view. Let `.page` grow from the top and
  // center only when it fits via min-height.
  const layoutFix = `
${scope} {
  display: block;
}
${scope} .page {
  min-height: 100vh;
  justify-content: center;
}
`;
  style.textContent = scopeViewerCss(VIEWER_STYLES, scope) + layoutFix;
  document.head.appendChild(style);

  const root = createRoot(host);
  root.render(
    <MemoryRouter initialEntries={[options.initialPath || "/"]}>
      <ViewerShell />
    </MemoryRouter>,
  );

  return {
    destroy() {
      root.unmount();
      style.remove();
      resetViewerRuntime();
    },
  };
}
