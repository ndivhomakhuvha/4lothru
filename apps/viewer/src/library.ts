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
  const tickets = readStorage<GuideTicket>(TICKETS_KEY);
  if (keyOf(release, guideId) in tickets) {
    delete tickets[keyOf(release, guideId)];
    writeStorage(TICKETS_KEY, tickets);
  }
}

/** Removes every locally imported guide and ticket link belonging to a release. */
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

  return changed;
}

/**
 * Renames a release across locally imported guides, their ticket links, and
 * supersededBy references. Returns true when at least one stored guide changed.
 */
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

  return changed;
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
