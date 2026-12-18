import { GuideCatalogSchema, type GuideCatalogEntry } from "@4lothru/guide-schema";
import { loadLocalGuides, localGuideCatalogEntry, loadTicketLink } from "./library";

export type GuideSummary = GuideCatalogEntry;

export interface GuideCatalogRepository {
  listGuides(): Promise<GuideSummary[]>;
}

function withLocalOverrides(remote: GuideSummary[]): GuideSummary[] {
  const merged = new Map<string, GuideSummary>();
  for (const entry of remote) merged.set(`${entry.release}::${entry.id}`, entry);
  for (const guide of loadLocalGuides()) {
    merged.set(`${guide.release}::${guide.id}`, localGuideCatalogEntry(guide));
  }
  return [...merged.values()]
    .map((entry) => {
      const ticket = loadTicketLink(entry.release, entry.id) ?? entry.ticket;
      return ticket ? { ...entry, ticket } : entry;
    })
    .sort((a, b) => `${a.release}/${a.id}`.localeCompare(`${b.release}/${b.id}`));
}

export class HttpGuideCatalogRepository implements GuideCatalogRepository {
  async listGuides(): Promise<GuideSummary[]> {
    try {
      const response = await fetch("/guides/index.json");
      if (!response.ok) throw new Error(`Guide catalog request failed with ${response.status}.`);
      const result = GuideCatalogSchema.safeParse(await response.json());
      if (!result.success) throw new Error("Guide catalog has an invalid format.");
      return withLocalOverrides(result.data);
    } catch (error) {
      const local = withLocalOverrides([]);
      if (local.length > 0) return local;
      throw error;
    }
  }
}

export async function loadGuideCatalog(): Promise<GuideSummary[]> {
  return new HttpGuideCatalogRepository().listGuides();
}
