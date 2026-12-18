import { GuideSchema, type Guide, type GuideCatalogEntry, type GuideTicket } from "@4lothru/guide-schema";

const LIBRARY_KEY = "4lothru:library";
const TICKETS_KEY = "4lothru:tickets";

interface LocalGuideRecord {
  guide: Guide;
  savedAt: string;
}

type LibraryStore = Record<string, LocalGuideRecord>;
type TicketStore = Record<string, GuideTicket>;

function keyOf(release: string, id: string): string {
  return `${release}::${id}`;
}

function readStorage<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeStorage<T>(key: string, value: Record<string, T>): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be unavailable or full; imported guides simply aren't persisted.
  }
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
  return record ? GuideSchema.safeParse(record.guide).success ? (record.guide as Guide) : null : null;
}

export function saveLocalGuide(guide: Guide): void {
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  store[keyOf(guide.release, guide.id)] = { guide, savedAt: new Date().toISOString() };
  writeStorage(LIBRARY_KEY, store);
}

export function removeLocalGuide(release: string, guideId: string): void {
  const store = readStorage<LocalGuideRecord>(LIBRARY_KEY);
  delete store[keyOf(release, guideId)];
  writeStorage(LIBRARY_KEY, store);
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
