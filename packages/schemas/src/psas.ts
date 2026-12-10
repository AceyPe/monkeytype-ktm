import { z } from "zod";
import { IdSchema } from "./util";

export const PSASchema = z.object({
  _id: IdSchema,
  message: z.string(),
  date: z.number().int().min(0).optional(),
  level: z.number().int().optional(),
  sticky: z.boolean().optional(),
});

export type PSA = z.infer<typeof PSASchema>;

/** -1 = error (red), 0 = notice (grey), 1 = highlight (main color) */
export const PSALevelSchema = z.union([
  z.literal(-1),
  z.literal(0),
  z.literal(1),
]);
export type PSALevel = z.infer<typeof PSALevelSchema>;

export const CreatePSARequestSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  level: PSALevelSchema,
  sticky: z.boolean(),
});
export type CreatePSARequest = z.infer<typeof CreatePSARequestSchema>;
