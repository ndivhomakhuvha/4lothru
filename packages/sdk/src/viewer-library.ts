import {
  GuideSchema,
  type Guide,
  type GuideCatalogEntry,
  type GuideTicket,
} from "../../guide-schema/src/index.js";

const LIBRARY_KEY = "4lothru:library";
const TICKETS_KEY = "4lothru:tickets";
const RELEASES_KEY = "4lothru:releases";
const SETTINGS_KEY = "4lothru:settings";
const HIDDEN_RELEASES_KEY = "4lothru:hidden-releases";
const HIDDEN_GUIDES_KEY = "4lothru:hidden-guides";

interface LocalGuideRecord {
  guide: Guide;
  savedAt: string;
}

type LibraryStore = Record<string, LocalGuideRecord>;
type TicketStore = Record<string, GuideTicket>;

function keyOf(release: string, id: string): string {
  return `${release}::${id}`;
}

const memoryStorage = new Map<string, string>();

function browserStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    // Storage can be blocked (private mode or sandboxed iframes).
  }
  return null;
}

function readStorageValue(key: string): string | null {
  const storage = browserStorage();
  if (storage) {
    try {
      return storage.getItem(key);
    } catch {
      // Fall through to memory.
    }
  }
  return memoryStorage.get(key) ?? null;
}

function writeStorageValue(key: string, value: string): void {
  const storage = browserStorage();
  if (storage) {
    try {
      storage.setItem(key, value);
      return;
    } catch {
      // Fall through to memory.
    }
  }
  memoryStorage.set(key, value);
}

/** Test helper: clears the in-memory storage fallback. */
export function resetViewerLibraryMemory(): void {
  memoryStorage.clear();
}

function readStorage<T>(key: string): Record<string, T> {
  try {
    const raw = readStorageValue(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeStorage<T>(key: string, value: Record<string, T>): void {
  writeStorageValue(key, JSON.stringify(value));
}

function readReleaseStore(): Record<string, { name: string }> {
  try {
    const raw = readStorageValue(RELEASES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const next: Record<string, { name: string }> = {};
      for (const entry of parsed) {
        if (typeof entry === "string" && entry.trim()) next[entry] = { name: entry };
      }
      return next;
    }
    return parsed && typeof parsed === "object" ? (parsed as Record<string, { name: string }>) : {};
  } catch {
    return {};
  }
}

function writeReleaseStore(store: Record<string, { name: string }>): void {
  writeStorageValue(RELEASES_KEY, JSON.stringify(store));
}

export function loadLocalGuides(): Guide[] {
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  const guides: Guide[] = [];
  for (const record of Object.values(store)) {
    const parsed = GuideSchema.safeParse(record?.guide);
    if (parsed.success) guides.push(parsed.data);
  }
  return guides;
}

export function getLocalGuide(release: string, guideId: string): Guide | null {
  const record = readStorage<LocalGuideRecord>(LIBRARY_KEY)[keyOf(release, guideId)];
  if (!record) return null;
  const parsed = GuideSchema.safeParse(record.guide);
  return parsed.success ? parsed.data : null;
}

export function saveLocalGuide(guide: Guide): void {
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  store[keyOf(guide.release, guide.id)] = { guide, savedAt: new Date().toISOString() };
  writeStorage(LIBRARY_KEY, store);
  addLocalRelease(guide.release);
  unhideLocalRelease(guide.release);
  unhideLocalGuide(guide.release, guide.id);
}

export function removeLocalGuide(release: string, guideId: string): void {
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  delete store[keyOf(release, guideId)];
  writeStorage(LIBRARY_KEY, store);
  const tickets = readStorage<GuideTicket>(TICKETS_KEY);
  if (keyOf(release, guideId) in tickets) {
    delete tickets[keyOf(release, guideId)];
    writeStorage(TICKETS_KEY, tickets);
  }
}

export function removeLocalRelease(release: string): boolean {
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  const next: LibraryStore = {};
  let changed = false;
  for (const [key, record] of Object.entries(store)) {
    const parsed = GuideSchema.safeParse(record?.guide);
    if (parsed.success && parsed.data.release === release) {
      changed = true;
      continue;
    }
    next[key] = record;
  }
  if (changed) writeStorage(LIBRARY_KEY, next);

  const tickets = readStorage<GuideTicket>(TICKETS_KEY);
  const nextTickets: TicketStore = {};
  let ticketsChanged = false;
  for (const [key, ticket] of Object.entries(tickets)) {
    if (key.startsWith(`${release}::`)) {
      ticketsChanged = true;
      continue;
    }
    nextTickets[key] = ticket;
  }
  if (ticketsChanged) writeStorage(TICKETS_KEY, nextTickets);

  const releases = readReleaseStore();
  if (release in releases) {
    delete releases[release];
    writeReleaseStore(releases);
    changed = true;
  }
  return changed;
}

export function renameLocalRelease(oldRelease: string, newRelease: string): boolean {
  if (oldRelease === newRelease) return false;
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  const next: LibraryStore = {};
  let changed = false;

  for (const [key, record] of Object.entries(store)) {
    const parsed = GuideSchema.safeParse(record?.guide);
    if (!parsed.success) {
      next[key] = record;
      continue;
    }
    let guide = parsed.data;
    let touched = false;
    if (guide.release === oldRelease) {
      guide = { ...guide, release: newRelease };
      touched = true;
    }
    if (guide.supersededBy?.release === oldRelease) {
      guide = { ...guide, supersededBy: { ...guide.supersededBy, release: newRelease } };
      touched = true;
    }
    if (touched) changed = true;
    next[keyOf(guide.release, guide.id)] = touched ? { ...record, guide } : record;
  }
  if (changed) writeStorage(LIBRARY_KEY, next);

  const tickets = readStorage<GuideTicket>(TICKETS_KEY);
  const nextTickets: TicketStore = {};
  let ticketsChanged = false;
  for (const [key, ticket] of Object.entries(tickets)) {
    const [ticketRelease, ...idParts] = key.split("::");
    const guideId = idParts.join("::");
    if (ticketRelease === oldRelease) {
      nextTickets[keyOf(newRelease, guideId)] = ticket;
      ticketsChanged = true;
    } else {
      nextTickets[key] = ticket;
    }
  }
  if (ticketsChanged) writeStorage(TICKETS_KEY, nextTickets);

  const releases = readReleaseStore();
  if (oldRelease in releases) {
    delete releases[oldRelease];
    releases[newRelease] = { name: newRelease };
    writeReleaseStore(releases);
    changed = true;
  }
  return changed;
}

export function normalizeReleaseName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Release name is required.");
  if (trimmed === "." || trimmed === ".." || /[\\/\0]/.test(trimmed)) {
    throw new Error("Release name must be a single path segment without slashes.");
  }
  return trimmed;
}

export function addLocalRelease(release: string): void {
  const name = normalizeReleaseName(release);
  const releases = readReleaseStore();
  releases[name] = { name };
  writeReleaseStore(releases);
  unhideLocalRelease(name);
}

export function loadLocalReleases(): string[] {
  return Object.keys(readReleaseStore());
}

function readStringSet(key: string): Set<string> {
  try {
    const raw = readStorageValue(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return new Set(
      Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [],
    );
  } catch {
    return new Set();
  }
}

function writeStringSet(key: string, value: Set<string>): void {
  writeStorageValue(key, JSON.stringify([...value]));
}

export function loadHiddenReleases(): string[] {
  return [...readStringSet(HIDDEN_RELEASES_KEY)];
}

export function hideLocalRelease(release: string): void {
  const hidden = readStringSet(HIDDEN_RELEASES_KEY);
  hidden.add(release);
  writeStringSet(HIDDEN_RELEASES_KEY, hidden);
}

export function unhideLocalRelease(release: string): void {
  const hidden = readStringSet(HIDDEN_RELEASES_KEY);
  if (hidden.delete(release)) writeStringSet(HIDDEN_RELEASES_KEY, hidden);
}

export function loadHiddenGuides(): string[] {
  return [...readStringSet(HIDDEN_GUIDES_KEY)];
}

export function hideLocalGuide(release: string, guideId: string): void {
  const hidden = readStringSet(HIDDEN_GUIDES_KEY);
  hidden.add(keyOf(release, guideId));
  writeStringSet(HIDDEN_GUIDES_KEY, hidden);
}

export function unhideLocalGuide(release: string, guideId: string): void {
  const hidden = readStringSet(HIDDEN_GUIDES_KEY);
  if (hidden.delete(keyOf(release, guideId))) writeStringSet(HIDDEN_GUIDES_KEY, hidden);
}

export function localGuideCatalogEntry(guide: Guide): GuideCatalogEntry {
  return {
    id: guide.id,
    title: guide.title,
    application: guide.application,
    release: guide.release,
    stepCount: guide.steps.length,
    startUrl: guide.start.url,
    status: guide.status,
    ...(guide.supersededBy ? { supersededBy: guide.supersededBy } : {}),
    ...(guide.feature ? { feature: guide.feature } : {}),
    ...(guide.ticket ? { ticket: guide.ticket } : {}),
    local: true,
  };
}

export function loadTicketLink(release: string, guideId: string): GuideTicket | null {
  return readStorage<GuideTicket>(TICKETS_KEY)[keyOf(release, guideId)] ?? null;
}

export function saveTicketLink(release: string, guideId: string, ticket: GuideTicket | null): void {
  const store = readStorage<GuideTicket>(TICKETS_KEY);
  const key = keyOf(release, guideId);
  if (ticket && (ticket.url || ticket.id)) store[key] = ticket;
  else delete store[key];
  writeStorage(TICKETS_KEY, store);
}

export function guideDataUrl(guide: Guide): string {
  const bytes = new TextEncoder().encode(JSON.stringify(guide));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:application/json;base64,${btoa(binary)}`;
}

export interface ViewerSettings {
  recordingEnabled: boolean;
}

export function loadSettings(): ViewerSettings {
  try {
    const raw = readStorageValue(SETTINGS_KEY);
    if (!raw) return { recordingEnabled: true };
    const parsed = JSON.parse(raw) as Partial<ViewerSettings>;
    return { recordingEnabled: parsed.recordingEnabled !== false };
  } catch {
    return { recordingEnabled: true };
  }
}

export function saveSettings(settings: ViewerSettings): void {
  writeStorageValue(SETTINGS_KEY, JSON.stringify(settings));
}
