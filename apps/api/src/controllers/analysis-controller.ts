import type { RequestHandler } from "express";
import { AnalysisService } from "../services/analysis-service";
import { analysisIdParamsSchema, analysisListQuerySchema, createAnalysisSchema } from "../validators/analysis-validator";
import { asyncHandler } from "../middleware/async-handler";

export class AnalysisController {
  public constructor(private readonly service: AnalysisService) {}

  public create: RequestHandler = asyncHandler(async (request, response) => {
    const input = createAnalysisSchema.parse(request.body);
    const data = await this.service.create(input);
    response.status(201).json({ data });
  });

  public list: RequestHandler = asyncHandler(async (request, response) => {
    const query = analysisListQuerySchema.parse(request.query);
    const result = await this.service.list(query);
    response.status(200).json(result);
  });

  public get: RequestHandler = asyncHandler(async (request, response) => {
    const { id } = analysisIdParamsSchema.parse(request.params);
    response.status(200).json({ data: await this.service.get(id) });
  });

  public delete: RequestHandler = asyncHandler(async (request, response) => {
    const { id } = analysisIdParamsSchema.parse(request.params);
    response.status(200).json({ data: await this.service.delete(id) });
  });
}
