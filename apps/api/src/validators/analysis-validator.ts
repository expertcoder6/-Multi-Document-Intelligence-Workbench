import { z } from "zod";
import { AnalysisMode, AnalysisStatus } from "@prisma/client";

const instructionSchema = z.string().trim().min(1).max(20_000);

export const createAnalysisSchema = z.object({
  title: z.string().trim().min(1).max(200),
  instruction: instructionSchema.optional(),
  userPrompt: instructionSchema.optional(),
  analysisMode: z.nativeEnum(AnalysisMode).optional(),
}).refine((value) => value.instruction !== undefined || value.userPrompt !== undefined, {
  message: "Provide an analysis instruction",
  path: ["instruction"],
}).transform((value) => ({
  title: value.title,
  userPrompt: value.instruction ?? value.userPrompt ?? "",
  analysisMode: value.analysisMode ?? AnalysisMode.INDIVIDUAL,
}));

export const analysisIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const analysisDocumentParamsSchema = z.object({
  analysisId: z.string().uuid(),
});

export const analysisListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(["createdAt", "updatedAt", "title", "status"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  status: z.nativeEnum(AnalysisStatus).optional(),
});

export type CreateAnalysisInput = z.infer<typeof createAnalysisSchema>;
export type AnalysisListQuery = z.infer<typeof analysisListQuerySchema>;
