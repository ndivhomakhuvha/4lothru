import { z } from "zod";
import { GuideReplacementSchema, GuideStatusSchema } from "./guide.js";
import { GuideTicketSchema } from "./ticket.js";

/** Storage-neutral summary fields used by the viewer catalog. */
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
    /** Feature name used to group recorded evidence. */
    feature: z.string().min(1).optional(),
    /** Optional link to the ticket this guide verifies. */
    ticket: GuideTicketSchema.optional(),
    /** True for guides imported/recorded in the viewer's local browser library. */
    local: z.boolean().optional(),
  })
  .strict();

export const GuideCatalogSchema = z.array(GuideCatalogEntrySchema);

export type GuideCatalogEntry = z.infer<typeof GuideCatalogEntrySchema>;
export type GuideCatalog = z.infer<typeof GuideCatalogSchema>;
