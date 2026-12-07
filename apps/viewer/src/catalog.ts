import { GuideCatalogSchema, type GuideCatalogEntry } from "@4lothru/guide-schema";
import { CLOUD_MODE, apiFetch } from "./cloud";

export type GuideSummary = GuideCatalogEntry;

export interface GuideCatalogRepository {
  listGuides(): Promise<GuideSummary[]>;
}

export class HttpGuideCatalogRepository implements GuideCatalogRepository {
  async listGuides(): Promise<GuideSummary[]> {
    const response = await (CLOUD_MODE ? apiFetch("/api/guides") : fetch("/guides/index.json"));
    if (!response.ok) throw new Error(`Guide catalog request failed with ${response.status}.`);
    const result = GuideCatalogSchema.safeParse(await response.json());
    if (!result.success) throw new Error("Guide catalog has an invalid format.");
    return result.data;
  }
}

export async function loadGuideCatalog(): Promise<GuideSummary[]> {
  return new HttpGuideCatalogRepository().listGuides();
}
