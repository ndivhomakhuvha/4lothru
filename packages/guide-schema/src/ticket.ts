import { z } from "zod";

const TicketObjectSchema = z
  .object({
    /** Ticket identifier, e.g. Jira issue key or GitHub issue number. */
    id: z.string().min(1).optional(),
    /** Deep link to the ticket in any ticketing system. */
    url: z.string().min(1).optional(),
    /** Human-readable label shown in the viewer. */
    label: z.string().min(1).optional(),
    /** Optional ticketing system name (Jira, GitHub, Linear, Azure DevOps, ...). */
    system: z.string().min(1).optional(),
  })
  .strict();

/**
 * A ticket link attached to a guide/feature. Accepts either a plain URL/id string
 * or an object so any ticketing system can be linked without a bespoke integration.
 */
export const GuideTicketSchema = z
  .union([z.string().min(1), TicketObjectSchema])
  .transform((value) => (typeof value === "string" ? { url: value } : value))
  .refine((ticket) => Boolean(ticket.id || ticket.url), {
    message: "A ticket must include an id or a url.",
  })
  .refine((ticket) => !ticket.url || /^https?:\/\//i.test(ticket.url), {
    message: "A ticket url must use http or https.",
  });

export type GuideTicket = {
  id?: string;
  url?: string;
  label?: string;
  system?: string;
};

export type GuideTicketInput = z.input<typeof GuideTicketSchema>;
