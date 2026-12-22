import { GuideCatalogSchema, type GuideCatalogEntry } from "@4lothru/guide-schema";
import {
  loadHiddenGuides,
  loadHiddenReleases,
  loadLocalGuides,
  loadTicketLink,
  localGuideCatalogEntry,
} from "./library";
import { catalogUrl, guideResourceUrl } from "./runtime";

export type GuideSummary = GuideCatalogEntry;

export interface FeatureSummary {
  name: string;
  guides: GuideSummary[];
}

export function guideFeatureName(guide: Pick<GuideSummary, "feature" | "title" | "id">): string {
  const feature = guide.feature?.trim();
  return feature || guide.title || guide.id;
}

/** Groups guides/scenarios under their feature for a release. */
export function groupGuidesByFeature(guides: GuideSummary[]): FeatureSummary[] {
  const groups = new Map<string, GuideSummary[]>();
  for (const guide of guides) {
    const name = guideFeatureName(guide);
    const current = groups.get(name) ?? [];
    current.push(guide);
    groups.set(name, current);
  }
  return [...groups.entries()]
    .map(([name, featureGuides]) => ({
      name,
      guides: featureGuides.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface GuideCatalogRepository {
  listGuides(): Promise<GuideSummary[]>;
}

function withLocalOverrides(remote: GuideSummary[]): GuideSummary[] {
  const hiddenReleases = new Set(loadHiddenReleases());
  const hiddenGuides = new Set(loadHiddenGuides());
  const merged = new Map<string, GuideSummary>();
  for (const entry of remote) {
    if (hiddenReleases.has(entry.release) || hiddenGuides.has(`${entry.release}::${entry.id}`)) continue;
    merged.set(`${entry.release}::${entry.id}`, entry);
  }
  for (const guide of loadLocalGuides()) {
    const entry = localGuideCatalogEntry(guide);
    if (hiddenReleases.has(entry.release) || hiddenGuides.has(`${entry.release}::${entry.id}`)) continue;
    merged.set(`${entry.release}::${entry.id}`, entry);
  }
  return [...merged.values()]
    .map((entry) => {
      const ticket = loadTicketLink(entry.release, entry.id) ?? entry.ticket;
      return ticket ? { ...entry, ticket } : entry;
    })
    .sort((a, b) => `${a.release}/${a.id}`.localeCompare(`${b.release}/${b.id}`));
}

export { guideResourceUrl };

export class HttpGuideCatalogRepository implements GuideCatalogRepository {
  async listGuides(): Promise<GuideSummary[]> {
    try {
      const response = await fetch(catalogUrl(), { credentials: "same-origin" });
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
