import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export type FrameworkName = "react" | "angular" | "vue" | "svelte" | "preact" | "solid" | "unknown";

export interface InstrumentedFile {
  file: string;
  changed: boolean;
}

export interface InstrumentResult {
  framework: FrameworkName;
  changed: boolean;
  files: InstrumentedFile[];
}

interface PackageJsonShape {
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
}

interface ImportDeclaration {
  start: number;
  end: number;
  text: string;
}

interface ImportSection {
  imports: ImportDeclaration[];
  firstCodeToken: number;
}

const TRAIL_IMPORT = 'import { Trail } from "4lothru";';
const TRAIL_INIT = "void Trail.init();";

function readPackageJson(cwd: string): PackageJsonShape {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(cwd, "package.json"), "utf8"));
    return parsed && typeof parsed === "object" ? (parsed as PackageJsonShape) : {};
  } catch {
    return {};
  }
}

function collectDependencies(pkg: PackageJsonShape): Set<string> {
  const names = new Set<string>();
  for (const field of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies, pkg.optionalDependencies]) {
    if (!field || typeof field !== "object") continue;
    for (const name of Object.keys(field)) names.add(name);
  }
  return names;
}

function scriptText(pkg: PackageJsonShape): string {
  if (!pkg.scripts || typeof pkg.scripts !== "object") return "";
  return Object.values(pkg.scripts)
    .filter((value): value is string => typeof value === "string")
    .join(" ");
}

function stripQueryAndHash(value: string): string {
  const index = value.search(/[?#]/);
  return index === -1 ? value : value.slice(0, index);
}

function toProjectFile(cwd: string, candidate: string): string | null {
  const cleaned = stripQueryAndHash(candidate.replace(/\\/g, "/"));
  if (!cleaned || /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(cleaned) || cleaned.startsWith("data:")) return null;

  const relative = cleaned.replace(/^\/+/, "").replace(/^\.\//, "");
  if (!relative) return null;

  const root = path.resolve(cwd);
  const absolute = path.resolve(root, relative);
  const relativeToRoot = path.relative(root, absolute);
  if (!relativeToRoot || relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) return null;
  if (relativeToRoot.split(path.sep).includes("node_modules")) return null;

  try {
    return statSync(absolute).isFile() ? absolute : null;
  } catch {
    return null;
  }
}

function firstProjectFile(cwd: string, candidates: string[]): string | null {
  for (const candidate of candidates) {
    const file = toProjectFile(cwd, candidate);
    if (file) return file;
  }
  return null;
}

function findIndexHtmlEntry(cwd: string): string | null {
  const htmlPath = path.join(cwd, "index.html");
  if (!existsSync(htmlPath)) return null;

  let html: string;
  try {
    html = readFileSync(htmlPath, "utf8");
  } catch {
    return null;
  }

  const candidates: Array<{ file: string; module: boolean; entryLike: boolean }> = [];
  const scriptPattern = /<script\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptPattern.exec(html)) !== null) {
    const attrs = match[1] ?? "";
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    const src = srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3];
    if (!src) continue;

    const cleanSrc = stripQueryAndHash(src);
    if (!/\.(?:[cm]?[jt]sx?)$/i.test(cleanSrc)) continue;
    const file = toProjectFile(cwd, cleanSrc);
    if (!file || candidates.some((candidate) => candidate.file === file)) continue;

    const module = /\btype\s*=\s*(?:"module"|'module'|module(?:\s|$))/i.test(attrs);
    const entryLike = /(?:^|\/)(?:main|index)\.[cm]?[jt]sx?$/i.test(cleanSrc);
    candidates.push({ file, module, entryLike });
  }

  const preferred =
    candidates.find((candidate) => candidate.module && candidate.entryLike) ??
    candidates.find((candidate) => candidate.entryLike) ??
    candidates.find((candidate) => candidate.module) ??
    candidates[0];
  return preferred?.file ?? null;
}

function angularEntries(cwd: string): string[] {
  const entries: string[] = [];
  const add = (candidate: string): void => {
    const file = toProjectFile(cwd, candidate);
    if (file && !entries.includes(file)) entries.push(file);
  };

  const angularJson = path.join(cwd, "angular.json");
  if (existsSync(angularJson)) {
    try {
      const config: unknown = JSON.parse(readFileSync(angularJson, "utf8"));
      if (config && typeof config === "object") {
        const projects = (config as Record<string, unknown>).projects;
        if (projects && typeof projects === "object") {
          for (const project of Object.values(projects as Record<string, unknown>)) {
            if (!project || typeof project !== "object") continue;
            const projectRecord = project as Record<string, unknown>;
            const targets = projectRecord.architect ?? projectRecord.targets;
            if (!targets || typeof targets !== "object") continue;
            const build = (targets as Record<string, unknown>).build;
            if (!build || typeof build !== "object") continue;
            const options = (build as Record<string, unknown>).options;
            if (!options || typeof options !== "object") continue;
            const optionRecord = options as Record<string, unknown>;
            for (const key of ["main", "browser"]) {
              const value = optionRecord[key];
              if (typeof value === "string" && /\.(?:[cm]?[jt]sx?)$/i.test(value)) add(value);
            }
          }
        }
      }
    } catch {
      // Fall back to the conventional Angular entry file.
    }
  }

  if (entries.length > 0) return entries;
  const fallback = firstProjectFile(cwd, ["src/main.ts", "src/main.js", "src/main.tsx", "src/main.jsx"]);
  return fallback ? [fallback] : [];
}

function reactEntries(cwd: string, pkg: PackageJsonShape, deps: Set<string>): string[] {
  const htmlEntry = findIndexHtmlEntry(cwd);
  if (htmlEntry) return [htmlEntry];

  const isCreateReactApp = deps.has("react-scripts") || /\breact-scripts\b/.test(scriptText(pkg));
  const candidates = isCreateReactApp
    ? [
        "src/index.tsx",
        "src/index.ts",
        "src/index.jsx",
        "src/index.js",
        "src/main.tsx",
        "src/main.ts",
        "src/main.jsx",
        "src/main.js",
      ]
    : [
        "src/main.tsx",
        "src/main.ts",
        "src/main.jsx",
        "src/main.js",
        "src/index.tsx",
        "src/index.ts",
        "src/index.jsx",
        "src/index.js",
      ];
  const file = firstProjectFile(cwd, candidates);
  return file ? [file] : [];
}

function browserEntries(cwd: string, candidates: string[]): string[] {
  const htmlEntry = findIndexHtmlEntry(cwd);
  if (htmlEntry) return [htmlEntry];
  const file = firstProjectFile(cwd, candidates);
  return file ? [file] : [];
}

function fallbackEntries(cwd: string): { framework: FrameworkName; files: string[] } {
  const htmlEntry = findIndexHtmlEntry(cwd);
  if (htmlEntry) return { framework: "unknown", files: [htmlEntry] };

  const angularMain = toProjectFile(cwd, "src/main.ts");
  if (angularMain) {
    try {
      const source = readFileSync(angularMain, "utf8");
      if (/\b(?:bootstrapApplication|platformBrowserDynamic)\s*\(/.test(source)) {
        return { framework: "angular", files: [angularMain] };
      }
    } catch {
      // Fall through to the generic entry candidates.
    }
  }

  const file = firstProjectFile(cwd, [
    "src/main.tsx",
    "src/main.ts",
    "src/main.jsx",
    "src/main.js",
    "src/index.tsx",
    "src/index.ts",
    "src/index.jsx",
    "src/index.js",
  ]);
  if (!file) return { framework: "unknown", files: [] };
  const framework: FrameworkName = /\.(?:tsx|jsx)$/i.test(file) ? "react" : "unknown";
  return { framework, files: [file] };
}

export function detectFrameworkEntries(cwd = process.cwd()): { framework: FrameworkName; files: string[] } {
  const pkg = readPackageJson(cwd);
  const deps = collectDependencies(pkg);

  if (deps.has("@angular/core") || deps.has("@angular/cli") || existsSync(path.join(cwd, "angular.json"))) {
    return { framework: "angular", files: angularEntries(cwd) };
  }
  if (deps.has("react") || deps.has("react-dom") || deps.has("react-scripts")) {
    return { framework: "react", files: reactEntries(cwd, pkg, deps) };
  }
  if (deps.has("vue")) {
    return {
      framework: "vue",
      files: browserEntries(cwd, [
        "src/main.ts",
        "src/main.js",
        "src/main.tsx",
        "src/main.jsx",
        "src/index.ts",
        "src/index.js",
      ]),
    };
  }
  if (deps.has("svelte") || deps.has("@sveltejs/kit")) {
    return {
      framework: "svelte",
      files: browserEntries(cwd, ["src/main.ts", "src/main.js"]),
    };
  }
  if (deps.has("preact")) {
    return {
      framework: "preact",
      files: browserEntries(cwd, [
        "src/main.tsx",
        "src/main.ts",
        "src/main.jsx",
        "src/main.js",
        "src/index.tsx",
        "src/index.ts",
      ]),
    };
  }
  if (deps.has("solid-js")) {
    return {
      framework: "solid",
      files: browserEntries(cwd, [
        "src/main.tsx",
        "src/main.ts",
        "src/main.jsx",
        "src/main.js",
        "src/index.tsx",
        "src/index.ts",
      ]),
    };
  }

  return fallbackEntries(cwd);
}

function isIdentifierChar(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z0-9_$]/.test(char);
}

function skipQuoted(source: string, start: number): number {
  const quote = source[start];
  if (quote !== '"' && quote !== "'" && quote !== "`") return start;
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === quote) return index + 1;
    index++;
  }
  return index;
}

function skipTrivia(source: string, start: number): number {
  let index = start;
  while (index < source.length) {
    const char = source[index];
    if (char !== undefined && /\s/.test(char)) {
      index++;
      continue;
    }
    if (char === "/" && source[index + 1] === "/") {
      index += 2;
      while (index < source.length && source[index] !== "\n" && source[index] !== "\r") index++;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      const close = source.indexOf("*/", index + 2);
      index = close === -1 ? source.length : close + 2;
      continue;
    }
    break;
  }
  return index;
}

function consumeDirective(source: string, start: number): number | null {
  const first = source[start];
  if (first !== '"' && first !== "'") return null;
  let index = skipQuoted(source, start);
  while (source[index] === " " || source[index] === "\t") index++;
  if (source[index] === ";") {
    index++;
    while (source[index] === " " || source[index] === "\t") index++;
  }
  const next = source[index];
  if (index < source.length && next !== "\n" && next !== "\r" && next !== "/") return null;
  return index;
}

function startsImport(source: string, index: number): boolean {
  if (!source.startsWith("import", index)) return false;
  const next = source[index + 6];
  if (isIdentifierChar(next)) return false;
  if (next === "." || next === "(") return false;
  return true;
}

function skipInlineComment(source: string, start: number): number | null {
  if (source[start] === "/" && source[start + 1] === "/") {
    let index = start + 2;
    while (index < source.length && source[index] !== "\n" && source[index] !== "\r") index++;
    return index;
  }
  if (source[start] === "/" && source[start + 1] === "*") {
    const close = source.indexOf("*/", start + 2);
    return close === -1 ? source.length : close + 2;
  }
  return null;
}

function scanImportEnd(source: string, start: number): number | null {
  let index = start;

  const importEquals = /^import\s+(?:type\s+)?[A-Za-z0-9_$]+\s*=/.exec(source.slice(start, start + 200));
  if (importEquals) {
    while (index < source.length) {
      const char = source[index];
      if (char === '"' || char === "'" || char === "`") {
        index = skipQuoted(source, index);
        continue;
      }
      const commentEnd = char === "/" ? skipInlineComment(source, index) : null;
      if (commentEnd !== null) {
        index = commentEnd;
        continue;
      }
      if (char === ";") return index + 1;
      if (char === "\n" || char === "\r") return index;
      index++;
    }
    return source.length;
  }

  let braceDepth = 0;
  while (index < source.length) {
    const char = source[index];
    const commentEnd = char === "/" ? skipInlineComment(source, index) : null;
    if (commentEnd !== null) {
      index = commentEnd;
      continue;
    }

    if (char === '"' || char === "'") {
      let end = skipQuoted(source, index);
      const lineEndIndex = source.indexOf("\n", end);
      const lineEnd = lineEndIndex === -1 ? source.length : lineEndIndex;
      const restOfLine = source.slice(end, lineEnd);
      if (/^\s+(?:with|assert)\b/.test(restOfLine)) {
        const keywordMatch = /^\s+(?:with|assert)\b/.exec(restOfLine);
        let attrIndex = end + (keywordMatch?.[0].length ?? 0);
        const brace = source.indexOf("{", attrIndex);
        if (brace !== -1) {
          let cursor = brace;
          let depth = 0;
          while (cursor < source.length) {
            const attrChar = source[cursor];
            if (attrChar === '"' || attrChar === "'" || attrChar === "`") {
              cursor = skipQuoted(source, cursor);
              continue;
            }
            const attrCommentEnd = attrChar === "/" ? skipInlineComment(source, cursor) : null;
            if (attrCommentEnd !== null) {
              cursor = attrCommentEnd;
              continue;
            }
            if (attrChar === "{") {
              depth++;
              cursor++;
              continue;
            }
            if (attrChar === "}") {
              depth--;
              cursor++;
              if (depth === 0) break;
              continue;
            }
            cursor++;
          }
          end = cursor;
        }
      }
      while (source[end] === " " || source[end] === "\t") end++;
      if (source[end] === ";") end++;
      return end;
    }

    if (char === "{") braceDepth++;
    else if (char === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (char === ";" && braceDepth === 0) return index + 1;
    else if ((char === "\n" || char === "\r") && braceDepth === 0) {
      const before = source.slice(start, index).trimEnd();
      if (!/[,{]$/.test(before) && !/\bfrom$/.test(before) && !/^import$/.test(before) && !/^import\s+type$/.test(before)) {
        return index;
      }
    }
    index++;
  }
  return null;
}

function analyzeImports(source: string): ImportSection {
  let cursor = 0;
  if (source.startsWith("#!")) {
    const lineEnd = source.search(/[\r\n]/);
    if (lineEnd === -1) {
      cursor = source.length;
    } else {
      cursor = lineEnd + (source[lineEnd] === "\r" && source[lineEnd + 1] === "\n" ? 2 : 1);
    }
  }

  while (true) {
    const next = skipTrivia(source, cursor);
    const directiveEnd = consumeDirective(source, next);
    if (directiveEnd === null) {
      cursor = next;
      break;
    }
    cursor = directiveEnd;
  }

  const imports: ImportDeclaration[] = [];
  let scan = cursor;
  let firstCodeToken = cursor;
  while (true) {
    const next = skipTrivia(source, scan);
    if (imports.length === 0) firstCodeToken = next;
    if (!startsImport(source, next)) break;
    const end = scanImportEnd(source, next);
    if (end === null || end <= next) break;
    imports.push({ start: next, end, text: source.slice(next, end) });
    scan = end;
  }

  if (imports.length > 0) {
    const lastImport = imports[imports.length - 1];
    firstCodeToken = skipTrivia(source, lastImport?.end ?? cursor);
  }
  return { imports, firstCodeToken };
}

function insertLines(source: string, index: number, lines: string[], eol: string): string {
  const before = source.slice(0, index);
  const after = source.slice(index);
  const leading = before.length > 0 && !/[\r\n]$/.test(before) ? eol : "";
  const block = lines.join(eol);
  const trailing = after.length === 0 || !/^[\r\n]/.test(after) ? eol : "";
  return `${before}${leading}${block}${trailing}${after}`;
}

function isRuntimeTrailImport(declaration: string): boolean {
  if (!/\bfrom\s*["']4lothru["']/.test(declaration)) return false;
  if (/^import\s+type\b/.test(declaration.trim())) return false;

  const named = /\{([\s\S]*?)\}/.exec(declaration);
  if (named) {
    return (named[1] ?? "")
      .split(",")
      .map((specifier) => specifier.trim())
      .some((specifier) => /^Trail\b/.test(specifier));
  }

  return /^import\s+Trail\b/.test(declaration.trim());
}

export function instrumentSource(
  source: string,
  lineEnding?: string,
): { content: string; changed: boolean } {
  const eol = lineEnding ?? (source.includes("\r\n") ? "\r\n" : "\n");
  const { imports, firstCodeToken } = analyzeImports(source);
  const hasInit = /\bTrail\s*\.\s*init\s*\(/.test(source);
  const hasDynamicTrailImport = /\bimport\s*\(\s*["']4lothru["']\s*\)/.test(source);
  const hasTrailImport =
    imports.some((declaration) => isRuntimeTrailImport(declaration.text)) ||
    (hasInit && hasDynamicTrailImport);
  if (hasInit && hasTrailImport) return { content: source, changed: false };

  let content = source;
  if (!hasInit) {
    const callIndex = imports.length > 0 ? (imports[imports.length - 1]?.end ?? firstCodeToken) : firstCodeToken;
    content = insertLines(content, callIndex, [TRAIL_INIT], eol);
  }
  if (!hasTrailImport) {
    const importIndex = imports.length > 0 ? (imports[0]?.start ?? firstCodeToken) : firstCodeToken;
    content = insertLines(content, importIndex, [TRAIL_IMPORT], eol);
  }
  return { content, changed: content !== source };
}

const VIEWER_ROUTE_BLOCK = [
  "{",
  "  path: '4lothru',",
  "  pathMatch: 'full',",
  "  children: [],",
  "}",
];

const VIEWER_ROUTE_INLINE = "{ path: '4lothru', pathMatch: 'full', children: [] }";

function routeArrayInsertionIndex(source: string): number | null {
  const namedRoutes = /(?:export\s+)?const\s+(?:routes|appRoutes|ROUTES)\s*(?::\s*[^=]+)?=\s*\[/g;
  const namedMatch = namedRoutes.exec(source);
  if (namedMatch) return namedMatch.index + namedMatch[0].length - 1;

  const inlineProvideRouter = /provideRouter\s*\(\s*\[/g;
  const providedMatch = inlineProvideRouter.exec(source);
  if (providedMatch) return providedMatch.index + providedMatch[0].length - 1;

  return null;
}

export function hasViewerRoute(source: string): boolean {
  return /\bpath\s*:\s*["'`]\/?4lothru\/?["'`]/.test(source);
}

function findMatchingBrace(source: string, openIndex: number): number {
  let depth = 0;
  let index = openIndex;
  while (index < source.length) {
    const char = source[index];
    if (char === '"' || char === "'" || char === "`") {
      index = skipQuoted(source, index);
      continue;
    }
    const commentEnd = char === "/" ? skipInlineComment(source, index) : null;
    if (commentEnd !== null) {
      index = commentEnd;
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return -1;
}

/**
 * Repairs the componentless route injected by older 4lothru versions, which
 * Angular rejects with NG04014 unless a component/loadComponent/redirectTo/
 * children/loadChildren property is present.
 */
function repairViewerRouteSource(
  source: string,
  eol: string,
): { content: string; changed: boolean } {
  const match = /\bpath\s*:\s*["'`]\/?4lothru\/?["'`]/.exec(source);
  if (!match) return { content: source, changed: false };
  const openIndex = source.lastIndexOf("{", match.index);
  if (openIndex === -1) return { content: source, changed: false };
  const closeIndex = findMatchingBrace(source, openIndex);
  if (closeIndex === -1) return { content: source, changed: false };

  const block = source.slice(openIndex, closeIndex + 1);
  if (/\b(?:component|loadComponent|redirectTo|children|loadChildren)\s*:/.test(block)) {
    return { content: source, changed: false };
  }

  const beforeClose = block.slice(0, -1);
  let repairedBlock: string;
  if (block.includes("\n") || block.includes("\r")) {
    const indentMatch = /(?:^|\r?\n)([ \t]*)path\s*:/.exec(block);
    const propertyIndent = indentMatch?.[1] ?? "  ";
    const trailingMatch = /[ \t\r\n]*$/.exec(beforeClose);
    const trailing = trailingMatch?.[0] ?? "";
    const contentEnd = beforeClose.length - trailing.length;
    const content = beforeClose.slice(0, contentEnd);
    const trailingComma = content.trimEnd().endsWith(",");
    const separator = trailingComma ? "" : ",";
    const finalComma = trailingComma ? "," : "";
    repairedBlock = `${content}${separator}${eol}${propertyIndent}children: []${finalComma}${trailing}}`;
  } else {
    const trailingMatch = /[ \t]*$/.exec(beforeClose);
    const trailing = trailingMatch?.[0] ?? "";
    const content = beforeClose.slice(0, beforeClose.length - trailing.length);
    const separator = content.trimEnd().endsWith(",") ? " " : ", ";
    repairedBlock = `${content}${separator}children: []${trailing}}`;
  }

  const content = `${source.slice(0, openIndex)}${repairedBlock}${source.slice(closeIndex + 1)}`;
  return { content, changed: content !== source };
}

export function instrumentAngularRoutesSource(
  source: string,
  lineEnding?: string,
): { content: string; changed: boolean; matched: boolean } {
  const eol = lineEnding ?? (source.includes("\r\n") ? "\r\n" : "\n");
  const bracketIndex = routeArrayInsertionIndex(source);
  if (bracketIndex === null) return { content: source, changed: false, matched: false };
  if (hasViewerRoute(source)) {
    const repaired = repairViewerRouteSource(source, eol);
    return { content: repaired.content, changed: repaired.changed, matched: true };
  }
  const after = source.slice(bracketIndex + 1);
  const nextContentIndex = after.search(/\S/);
  const nextChar = nextContentIndex === -1 ? undefined : after[nextContentIndex];

  let insertion: string;
  if (nextChar === undefined || nextChar === "]") {
    const closeIndex = source.indexOf("]", bracketIndex + 1);
    const emptyArray = source.slice(bracketIndex + 1, closeIndex === -1 ? bracketIndex + 1 : closeIndex).trim() === "";
    insertion = emptyArray ? VIEWER_ROUTE_INLINE : `${eol}  ${VIEWER_ROUTE_BLOCK.join(`${eol}  `)},${eol}`;
  } else if (/^[ \t]*\r?\n/.test(after)) {
    const lineStart = /^[ \t]*\r?\n([ \t]*)\S/.exec(after);
    const indent = lineStart?.[1] ?? "  ";
    const block = [
      `${indent}{`,
      `${indent}  path: '4lothru',`,
      `${indent}  pathMatch: 'full',`,
      `${indent}  children: [],`,
      `${indent}},`,
    ].join(eol);
    insertion = `${eol}${block}`;
  } else {
    const leading = /^[ \t]*/.exec(after)?.[0] ?? "";
    insertion = `${leading}${VIEWER_ROUTE_INLINE},`;
  }

  const content = `${source.slice(0, bracketIndex + 1)}${insertion}${source.slice(bracketIndex + 1)}`;
  return { content, changed: content !== source, matched: true };
}

function angularSourceRoots(cwd: string): string[] {
  const roots = new Set<string>();
  const angularJson = path.join(cwd, "angular.json");

  if (existsSync(angularJson)) {
    try {
      const config = JSON.parse(readFileSync(angularJson, "utf8")) as {
        projects?: Record<string, { sourceRoot?: unknown; root?: unknown }>;
      };
      for (const project of Object.values(config.projects ?? {})) {
        if (!project || typeof project !== "object") continue;
        if (typeof project.sourceRoot === "string" && project.sourceRoot.trim()) {
          roots.add(project.sourceRoot.trim());
        } else if (typeof project.root === "string" && project.root.trim()) {
          roots.add(path.join(project.root.trim(), "src"));
        }
      }
    } catch {
      // Fall back to the conventional source directories below.
    }
  }

  if (roots.size === 0) {
    roots.add("src");
    if (existsSync(path.join(cwd, "app"))) roots.add("app");
  }

  return [...roots].map((root) => path.resolve(cwd, root));
}

function findAngularRouteFiles(cwd: string): string[] {
  const results: string[] = [];
  const ignored = new Set(["node_modules", "dist", ".git", ".angular", "target", "coverage"]);

  const walk = (directory: string, depth: number): void => {
    if (depth > 8) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignored.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(path.join(directory, entry.name), depth + 1);
        continue;
      }
      if (!/\.(?:routes\.[cm]?[jt]s|routing\.module\.[cm]?[jt]s)$/i.test(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (!results.includes(file)) results.push(file);
    }
  };

  for (const root of angularSourceRoots(cwd)) {
    if (existsSync(root)) walk(root, 0);
  }
  return results;
}

export function instrumentAngularViewerRoute(cwd = process.cwd()): InstrumentedFile[] {
  const results: InstrumentedFile[] = [];

  for (const file of findAngularRouteFiles(cwd)) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }

    const { content, changed, matched } = instrumentAngularRoutesSource(source);
    if (!matched) continue;
    if (changed) {
      try {
        writeFileSync(file, content);
      } catch {
        results.push({ file, changed: false });
        continue;
      }
    }
    results.push({ file, changed });
  }

  return results;
}

export function instrumentFrameworkEntry(cwd = process.cwd()): InstrumentResult {
  const { framework, files } = detectFrameworkEntries(cwd);
  const results: InstrumentedFile[] = [];

  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const { content, changed } = instrumentSource(source);
    if (changed) {
      try {
        writeFileSync(file, content);
      } catch {
        results.push({ file, changed: false });
        continue;
      }
    }
    results.push({ file, changed });
  }

  return {
    framework,
    changed: results.some((entry) => entry.changed),
    files: results,
  };
}
