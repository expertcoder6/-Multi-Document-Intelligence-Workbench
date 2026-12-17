import type { RequestHandler } from "express";
import { asyncHandler } from "../middleware/async-handler";
import { DocumentProcessingService, getProcessingStatus } from "../services/document-processing-service";
import { analysisDocumentParamsSchema } from "../validators/analysis-validator";

export class DocumentProcessingController {
  public constructor(private readonly service = new DocumentProcessingService()) {}

  public process: RequestHandler = asyncHandler(async (request, response) => {
    const { analysisId } = analysisDocumentParamsSchema.parse(request.params);
    const results = await this.service.processAnalysis(analysisId);
    response.status(results.some((result) => result.status === "failed") ? 207 : 200).json({ data: results });
  });

  public status: RequestHandler = asyncHandler(async (request, response) => {
    const { analysisId } = analysisDocumentParamsSchema.parse(request.params);
    response.status(200).json({ data: await getProcessingStatus(analysisId) });
  });
}

