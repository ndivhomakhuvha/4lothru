import { z } from "zod";
import { GuideTicketSchema } from "./ticket.js";

/** Lifecycle of a single step in an evidence run. */
export const EvidenceStepStatusSchema = z.enum(["running", "passed", "failed", "skipped"]);
export type EvidenceStepStatus = z.infer<typeof EvidenceStepStatusSchema>;

export const EvidenceStepSchema = z
  .object({
    stepId: z.string(),
    stepIndex: z.number().int().nonnegative(),
    status: EvidenceStepStatusSchema,
    detail: z.string().optional(),
    /** Base64 data URL captured by the SDK when the step passed or failed. */
    screenshot: z.string().optional(),
    /** True when the SDK adapted the step's target to a changed UI. */
    healed: z.boolean().optional(),
    healedTarget: z.record(z.unknown()).optional(),
    /** True when the step is prerequisite/setup work (e.g. login). */
    setup: z.boolean().optional(),
    createdAt: z.string().optional(),
  })
  .passthrough();
export type EvidenceStep = z.infer<typeof EvidenceStepSchema>;

export const EvidenceRunStatusSchema = z.enum(["running", "passed", "failed"]);
export type EvidenceRunStatus = z.infer<typeof EvidenceRunStatusSchema>;

/**
 * Storage-neutral evidence bundle for one guide run. It is saved locally in the
 * browser (no server or database) and can be exported as JSON or a self-contained
 * HTML report to attach to a ticket.
 */
export const EvidenceRunSchema = z
  .object({
    id: z.string().min(1),
    guideId: z.string().min(1),
    release: z.string().min(1),
    application: z.string().optional(),
    title: z.string().optional(),
    feature: z.string().optional(),
    ticket: GuideTicketSchema.optional(),
    status: EvidenceRunStatusSchema,
    url: z.string().optional(),
    recordingEnabled: z.boolean().optional(),
    totalSteps: z.number().int().nonnegative().optional(),
    startedAt: z.string(),
    completedAt: z.string().optional(),
    /** Final screen shown when the guide completes (or the tester exits at the last step). */
    completionScreenshot: z.string().optional(),
    steps: z.array(EvidenceStepSchema),
    sourceOrigin: z.string().optional(),
  })
  .passthrough();
export type EvidenceRun = z.infer<typeof EvidenceRunSchema>;

export const EvidenceBundleSchema = z
  .object({
    exportedAt: z.string(),
    runs: z.array(EvidenceRunSchema),
  })
  .passthrough();
export type EvidenceBundle = z.infer<typeof EvidenceBundleSchema>;
