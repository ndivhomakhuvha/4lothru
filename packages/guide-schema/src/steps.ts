import { z } from "zod";
import { TargetSchema } from "./target.js";

const id = z.string().min(1);
const instruction = z.string().min(1);
const autoAdvance = z.boolean().optional();

/**
 * A prerequisite condition for a step. Steps whose condition is not met are
 * skipped automatically, which lets reusable login/setup base guides no-op when
 * the tester is already signed in.
 */
export const StepConditionSchema = z
  .object({
    /** Run the step only when this target exists. */
    present: TargetSchema.optional(),
    /** Run the step only when this target does not exist. */
    absent: TargetSchema.optional(),
    /** How long to wait for the condition to become true. Defaults to 1500ms. */
    timeoutMs: z.number().int().positive().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.present || value.absent), {
    message: "A step condition must specify present and/or absent.",
  });
export type StepCondition = z.infer<typeof StepConditionSchema>;

const stepOptions = {
  /** Per-step target/condition timeout in milliseconds. */
  timeoutMs: z.number().int().positive().optional(),
  /** Optional condition that skips the step when unmet. */
  when: StepConditionSchema.optional(),
  /** Marks prerequisite/setup work (e.g. login) rather than feature work. */
  setup: z.boolean().optional(),
};

export const ClickStepSchema = z
  .object({ id, action: z.literal("click"), target: TargetSchema, instruction, autoAdvance, ...stepOptions })
  .strict();

export const InputStepSchema = z
  .object({
    id,
    action: z.literal("input"),
    target: TargetSchema,
    value: z.string(),
    /**
     * Require the tester to enter exactly `value`. By default any value the
     * field accepts satisfies the step.
     */
    exactValue: z.boolean().optional(),
    instruction,
    autoAdvance,
    ...stepOptions,
  })
  .strict();

export const SelectStepSchema = z
  .object({
    id,
    action: z.literal("select"),
    target: TargetSchema,
    value: z.string(),
    /** Require exactly the option in `value`; by default any valid option works. */
    exactValue: z.boolean().optional(),
    instruction,
    autoAdvance,
    ...stepOptions,
  })
  .strict();

export const VerifyStepSchema = z
  .object({ id, action: z.literal("verify"), target: TargetSchema, instruction, ...stepOptions })
  .strict();

export const NavigateStepSchema = z
  .object({ id, action: z.literal("navigate"), url: z.string().min(1), instruction, when: stepOptions.when, setup: stepOptions.setup })
  .strict();

export const WaitStepSchema = z
  .object({
    id,
    action: z.literal("wait"),
    target: TargetSchema.optional(),
    timeoutMs: z.number().int().positive().optional(),
    when: stepOptions.when,
    setup: stepOptions.setup,
    instruction,
  })
  .strict();

/** Discriminated union keyed on `action`, so each step carries only the fields it needs. */
export const GuideStepSchema = z.discriminatedUnion("action", [
  ClickStepSchema,
  InputStepSchema,
  SelectStepSchema,
  VerifyStepSchema,
  NavigateStepSchema,
  WaitStepSchema,
]);

export type ClickStep = z.infer<typeof ClickStepSchema>;
export type InputStep = z.infer<typeof InputStepSchema>;
export type SelectStep = z.infer<typeof SelectStepSchema>;
export type VerifyStep = z.infer<typeof VerifyStepSchema>;
export type NavigateStep = z.infer<typeof NavigateStepSchema>;
export type WaitStep = z.infer<typeof WaitStepSchema>;
export type GuideStep = z.infer<typeof GuideStepSchema>;
export type GuideActionType = GuideStep["action"];

const placementFields = {
  before: z.string().min(1).optional(),
  after: z.string().min(1).optional(),
};

/** A source-only step that is inserted relative to a step inherited from a base guide. */
export const AuthorGuideStepSchema = z.discriminatedUnion("action", [
  ClickStepSchema.extend(placementFields),
  InputStepSchema.extend(placementFields),
  SelectStepSchema.extend(placementFields),
  VerifyStepSchema.extend(placementFields),
  NavigateStepSchema.extend(placementFields),
  WaitStepSchema.extend(placementFields),
]);

export type AuthorGuideStep = z.infer<typeof AuthorGuideStepSchema>;
