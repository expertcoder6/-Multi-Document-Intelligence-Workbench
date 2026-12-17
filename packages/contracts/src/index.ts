import { z } from "zod";

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
  requestId: z.string(),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export const analysisRequestSchema = z.object({
  instruction: z.string().trim().min(1).max(10_000),
  documentIds: z.array(z.string().uuid()).min(1).max(50),
});

export type AnalysisRequest = z.infer<typeof analysisRequestSchema>;
