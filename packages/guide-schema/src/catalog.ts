import { z } from "zod";

/** Storage-neutral summary fields used by the viewer and future catalog APIs. */
export const GuideCatalogEntrySchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    application: z.string().min(1),
    release: z.string().min(1),
    stepCount: z.number().int().nonnegative(),
    startUrl: z.string().min(1),
  })
  .strict();

export const GuideCatalogSchema = z.array(GuideCatalogEntrySchema);

export type GuideCatalogEntry = z.infer<typeof GuideCatalogEntrySchema>;
export type GuideCatalog = z.infer<typeof GuideCatalogSchema>;
