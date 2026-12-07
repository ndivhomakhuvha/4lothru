import { z } from "zod";
import { GuideReplacementSchema, GuideStatusSchema } from "./guide.js";

/** Storage-neutral summary fields used by the viewer and future catalog APIs. */
export const GuideCatalogEntrySchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    application: z.string().min(1),
    release: z.string().min(1),
    stepCount: z.number().int().nonnegative(),
    startUrl: z.string().min(1),
    /** Defaults to active so catalogs built before lifecycle metadata still load. */
    status: GuideStatusSchema.default("active"),
    supersededBy: GuideReplacementSchema.optional(),
    /** Hosted workspaces may restrict a guide to its creator and admins. */
    visibility: z.enum(["workspace", "private"]).optional(),
    createdBy: z.string().optional(),
  })
  .strict();

export const GuideCatalogSchema = z.array(GuideCatalogEntrySchema);

export type GuideCatalogEntry = z.infer<typeof GuideCatalogEntrySchema>;
export type GuideCatalog = z.infer<typeof GuideCatalogSchema>;
