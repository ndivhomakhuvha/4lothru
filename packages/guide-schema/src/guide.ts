import { z } from "zod";
import { AuthorGuideStepSchema, GuideStepSchema } from "./steps.js";
import { GuideTicketSchema } from "./ticket.js";

/** Lifecycle state shown by the viewer and catalog. */
export const GuideStatusSchema = z.enum(["active", "superseded", "archived"]);
export type GuideStatus = z.infer<typeof GuideStatusSchema>;

/** Points at the guide that replaces a superseded one. */
export const GuideReplacementSchema = z
  .object({ release: z.string().min(1), id: z.string().min(1) })
  .strict();
export type GuideReplacement = z.infer<typeof GuideReplacementSchema>;

const lifecycleFields = {
  /** Whether this guide is current. Defaults to active. */
  status: GuideStatusSchema.default("active"),
  /** Required when status is superseded; points at the current replacement. */
  supersededBy: GuideReplacementSchema.optional(),
};

const featureFields = {
  /** Feature name used to group evidence screenshots (defaults to the guide title/id). */
  feature: z.string().min(1).optional(),
  /** Optional link to a ticket in any ticketing system. */
  ticket: GuideTicketSchema.optional(),
};

function refineLifecycle(
  guide: { status: GuideStatus; supersededBy?: GuideReplacement },
  context: z.RefinementCtx,
): void {
  if (guide.status === "superseded" && !guide.supersededBy) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["supersededBy"],
      message: "A superseded guide must set supersededBy.",
    });
  }

  if (guide.status !== "superseded" && guide.supersededBy) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["supersededBy"],
      message: "supersededBy is only valid when status is superseded.",
    });
  }
}

/**
 * `.passthrough()` keeps unknown top-level keys (e.g. future `meta` blocks used by
 * a browser recorder) so older guides stay forward-compatible without a schema bump.
 */
export const GuideSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    application: z.string().min(1),
    release: z.string().min(1),
    start: z.object({ url: z.string().min(1) }).strict(),
    steps: z.array(GuideStepSchema).min(1, "A guide must contain at least one step."),
    ...lifecycleFields,
    ...featureFields,
  })
  .passthrough()
  .superRefine(refineLifecycle);

export type Guide = z.infer<typeof GuideSchema>;

/**
 * Authoring guides may extend another guide from the same release. Extension steps
 * are additive and must declare one stable insertion anchor.
 */
export const AuthorGuideSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    application: z.string().min(1),
    release: z.string().min(1),
    start: z.object({ url: z.string().min(1) }).strict(),
    extends: z.string().min(1).optional(),
    steps: z.array(AuthorGuideStepSchema),
    ...lifecycleFields,
    ...featureFields,
  })
  .passthrough()
  .superRefine((guide, context) => {
    refineLifecycle(guide, context);

    if (!guide.extends && guide.steps.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["steps"],
        message: "A standalone guide must contain at least one step.",
      });
    }

    guide.steps.forEach((step, index) => {
      const hasBefore = step.before !== undefined;
      const hasAfter = step.after !== undefined;

      if (hasBefore && hasAfter) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["steps", index],
          message: "An extension step must use either before or after, not both.",
        });
      }

      if (guide.extends && !hasBefore && !hasAfter) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["steps", index],
          message: "An extension step must specify before or after.",
        });
      }

      if (!guide.extends && (hasBefore || hasAfter)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["steps", index],
          message: "before and after are only valid on a guide with extends.",
        });
      }
    });
  });

export type AuthorGuide = z.infer<typeof AuthorGuideSchema>;
