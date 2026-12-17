import type { RequestHandler } from "express";
import { asyncHandler } from "../middleware/async-handler";
import { AppError } from "../errors/app-error";
import { DocumentService } from "../services/document-service";
import { analysisDocumentParamsSchema } from "../validators/analysis-validator";
import { documentIdParamsSchema } from "../validators/document-validator";

export class DocumentController {
  public constructor(private readonly service: DocumentService) {}

  public assertAnalysisExists: RequestHandler = asyncHandler(async (request, _response, next) => {
    const { analysisId } = analysisDocumentParamsSchema.parse(request.params);
    await this.service.assertAnalysisExists(analysisId);
    next();
  });

  public upload: RequestHandler = asyncHandler(async (request, response) => {
    const { analysisId } = analysisDocumentParamsSchema.parse(request.params);
    const files = request.files;
    if (!Array.isArray(files) || files.length === 0) {
      throw new AppError(400, "FILES_REQUIRED", "Upload at least one file in the 'files' field");
    }
    const batch = await this.service.upload(analysisId, files);
    response.status(batch.statusCode).json({ data: batch.results });
  });

  public listForAnalysis: RequestHandler = asyncHandler(async (request, response) => {
    const { analysisId } = analysisDocumentParamsSchema.parse(request.params);
    response.status(200).json({ data: await this.service.list(analysisId) });
  });

  public get: RequestHandler = asyncHandler(async (request, response) => {
    const { id } = documentIdParamsSchema.parse(request.params);
    response.status(200).json({ data: await this.service.get(id) });
  });

  public delete: RequestHandler = asyncHandler(async (request, response) => {
    const { id } = documentIdParamsSchema.parse(request.params);
    response.status(200).json({ data: await this.service.delete(id) });
  });
}
