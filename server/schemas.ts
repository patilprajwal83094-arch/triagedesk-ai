import { z } from 'zod';
import {
  CATEGORIES,
  PRIORITIES,
  SENTIMENTS,
  TEAMS,
} from '../src/shared/types.ts';

export const MAX_TICKET_LENGTH = 2000;
export const MAX_SUBJECT_LENGTH = 200;
export const MAX_REPLY_LENGTH = 2000;
export const MAX_BATCH_SIZE = 100;

/**
 * Sanitizes control characters while keeping normal punctuation and newlines.
 * Note: React escapes HTML automatically on render; we still strip NUL bytes
 * and normalize whitespace for clean storage and prompt safety.
 */
export function sanitizeText(value: string): string {
  return value
    .replace(/\u0000/g, '')
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();
}

export const TicketInputSchema = z.object({
  ticket_id: z
    .string()
    .trim()
    .max(64, 'Ticket ID must be 64 characters or fewer.')
    .regex(/^[A-Za-z0-9_#-]*$/, 'Ticket ID may only contain letters, numbers, -, _, or #.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  subject: z
    .string()
    .max(MAX_SUBJECT_LENGTH, `Subject must be ${MAX_SUBJECT_LENGTH} characters or fewer.`)
    .optional()
    .default('')
    .transform((v) => sanitizeText(v)),
  body: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 5, {
      message: 'Ticket text must contain at least 5 meaningful characters.',
    })
    .refine((v) => v.length <= MAX_TICKET_LENGTH, {
      message: `Ticket text is capped at ${MAX_TICKET_LENGTH} characters.`,
    }),
  mode: z.enum(['ai', 'deterministic']).optional().default('ai'),
});

export const BatchTicketInputSchema = z.object({
  tickets: z
    .array(
      z.object({
        ticket_id: z
          .string()
          .trim()
          .max(64)
          .optional()
          .transform((v) => (v && v.length > 0 ? v : undefined)),
        subject: z
          .string()
          .max(MAX_SUBJECT_LENGTH)
          .optional()
          .default('')
          .transform((v) => sanitizeText(v)),
        body: z
          .string()
          .transform((v) => sanitizeText(v))
          .refine((v) => v.length >= 5, { message: 'Ticket body too short.' })
          .refine((v) => v.length <= MAX_TICKET_LENGTH, {
            message: `Ticket body exceeds ${MAX_TICKET_LENGTH} characters.`,
          }),
      }),
    )
    .min(1, 'At least one ticket is required for batch processing.')
    .max(MAX_BATCH_SIZE, `Batch size cannot exceed ${MAX_BATCH_SIZE} tickets.`),
  mode: z.enum(['ai', 'deterministic']).optional().default('ai'),
});

export const AIClassificationSchema = z
  .object({
    category: z.enum(CATEGORIES),
    priority: z.enum(PRIORITIES),
    sentiment: z.enum(SENTIMENTS),
    team: z.enum(TEAMS),
    reply: z
      .string()
      .transform((v) => sanitizeText(v))
      .refine((v) => v.length >= 15, {
        message: 'Generated reply is too short.',
      })
      .refine((v) => v.length <= MAX_REPLY_LENGTH, {
        message: 'Generated reply exceeds maximum length.',
      }),
  })
  .strict();

export const ReplyUpdateSchema = z.object({
  reply: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 5, {
      message: 'Reply must be at least 5 characters.',
    })
    .refine((v) => v.length <= MAX_REPLY_LENGTH, {
      message: `Reply must be ${MAX_REPLY_LENGTH} characters or fewer.`,
    }),
});

export const TicketFilterSchema = z.object({
  category: z.enum(CATEGORIES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  sentiment: z.enum(SENTIMENTS).optional(),
  team: z.enum(TEAMS).optional(),
  search: z.string().max(120).optional(),
});

export const EvaluateRequestSchema = z.object({
  mode: z.enum(['ai', 'deterministic']).optional().default('deterministic'),
});
