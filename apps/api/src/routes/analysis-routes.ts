import { Router } from "express";
import { AnalysisController } from "../controllers/analysis-controller";
import { AnalysisService } from "../services/analysis-service";
import { analysisIdParamsSchema, analysisListQuerySchema, createAnalysisSchema } from "../validators/analysis-validator";
import { validateBody, validateParams, validateQuery } from "../middleware/validation";

export function createAnalysisRouter(service: AnalysisService): Router {
  const router = Router();
  const controller = new AnalysisController(service);

  router.post("/", validateBody(createAnalysisSchema), controller.create);
  router.get("/", validateQuery(analysisListQuerySchema), controller.list);
  router.get("/:id", validateParams(analysisIdParamsSchema), controller.get);
  router.delete("/:id", validateParams(analysisIdParamsSchema), controller.delete);
  return router;
}
