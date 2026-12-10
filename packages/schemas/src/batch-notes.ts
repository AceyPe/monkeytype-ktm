import { z } from "zod";
import { IdSchema } from "./util";

/** One line in a batch note list, shown as plain text. */
const BatchNoteEntrySchema = z.string().trim().min(1).max(500);
const BatchNoteListSchema = z.array(BatchNoteEntrySchema).max(50);

export const BatchNoteSchema = z.object({
  _id: IdSchema,
  version: z.string(),
  name: z.string(),
  features: z.array(z.string()).optional(),
  fixes: z.array(z.string()).optional(),
  majorUpdates: z.array(z.string()).optional(),
  date: z.number().int().min(0),
});
export type BatchNote = z.infer<typeof BatchNoteSchema>;

export const BatchNoteRequestSchema = z.object({
  version: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  features: BatchNoteListSchema.optional(),
  fixes: BatchNoteListSchema.optional(),
  majorUpdates: BatchNoteListSchema.optional(),
});
export type BatchNoteRequest = z.infer<typeof BatchNoteRequestSchema>;
