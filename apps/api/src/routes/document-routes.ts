import { Router } from "express";
import { DocumentController } from "../controllers/document-controller";
import { DocumentProcessingController } from "../controllers/document-processing-controller";
import { createDocumentUploadMiddleware } from "../middleware/document-upload";
import { processingRateLimit, uploadRateLimit } from "../middleware/rate-limit";
import { validateParams } from "../middleware/validation";
import { DocumentService } from "../services/document-service";
import { DocumentProcessingService } from "../services/document-processing-service";
import { LocalDocumentStorage } from "../storage/local-document-storage";
import { analysisDocumentParamsSchema } from "../validators/analysis-validator";
import { documentIdParamsSchema } from "../validators/document-validator";

export function createDocumentRouter(service: DocumentService, storage: LocalDocumentStorage, processingService?: DocumentProcessingService): Router {
  const router = Router();
  const controller = new DocumentController(service);
  const processingController = new DocumentProcessingController(processingService ?? new DocumentProcessingService(undefined, storage));
  const receiveFiles = createDocumentUploadMiddleware(storage);

  router.post(
    "/analyses/:analysisId/documents",
    validateParams(analysisDocumentParamsSchema),
    controller.assertAnalysisExists,
    uploadRateLimit,
    receiveFiles,
    controller.upload,
  );
  router.get(
    "/analyses/:analysisId/documents",
    validateParams(analysisDocumentParamsSchema),
    controller.listForAnalysis,
  );
  router.post(
    "/analyses/:analysisId/process-documents",
    validateParams(analysisDocumentParamsSchema),
    processingRateLimit,
    processingController.process,
  );
  router.get(
    "/analyses/:analysisId/documents/status",
    validateParams(analysisDocumentParamsSchema),
    processingController.status,
  );
  router.get("/documents/:id", validateParams(documentIdParamsSchema), controller.get);
  router.delete("/documents/:id", validateParams(documentIdParamsSchema), controller.delete);
  return router;
}
