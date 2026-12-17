import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import multer from "multer";
import { Prisma } from "@prisma/client";
import pino from "pino";
import { randomUUID } from "node:crypto";
import { env } from "./config/env";
import { prisma, checkDatabaseConnection } from "./db/prisma";
import { AppError } from "./errors/app-error";
import { apiRateLimit } from "./middleware/rate-limit";
import { requestLogger } from "./middleware/request-logger";
import { createAnalysisRouter } from "./routes/analysis-routes";
import { createDocumentRouter } from "./routes/document-routes";
import { AnalysisService } from "./services/analysis-service";
import { DocumentService } from "./services/document-service";
import { DocumentProcessingService } from "./services/document-processing-service";
import { LocalDocumentStorage } from "./storage/local-document-storage";

const logger = pino({ level: env.LOG_LEVEL });

export interface AppDependencies {
  readonly analysisService?: AnalysisService;
  readonly documentService?: DocumentService;
  readonly documentProcessingService?: DocumentProcessingService;
  readonly storage?: LocalDocumentStorage;
  readonly databaseHealthCheck?: () => Promise<void>;
}

export function createApp(dependencies: AppDependencies = {}): express.Express {
  const storage = dependencies.storage ?? new LocalDocumentStorage();
  const analysisService = dependencies.analysisService ?? new AnalysisService(undefined, storage);
  const documentService = dependencies.documentService ?? new DocumentService(undefined, undefined, storage);
  const databaseHealthCheck = dependencies.databaseHealthCheck ?? checkDatabaseConnection;
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN }));
  app.use(express.json({ limit: "1mb" }));
  app.use((_request, response, next) => {
    const requestId = randomUUID();
    response.locals.requestId = requestId;
    response.setHeader("X-Request-Id", requestId);
    next();
  });
  app.use(requestLogger);
  app.use("/api", apiRateLimit);

  app.get("/api/health", async (_request, response) => {
    try {
      await databaseHealthCheck();
      response.status(200).json({ data: { status: "ok", database: "ok" } });
    } catch (error: unknown) {
      logger.warn({
        requestId: response.locals.requestId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "API health check found database unavailable");
      response.status(503).json({
        error: { code: "DATABASE_UNAVAILABLE", message: "The database is not available" },
        requestId: response.locals.requestId,
      });
    }
  });
  app.get("/health/live", (_request, response) => {
    response.status(200).json({ data: { status: "ok" } });
  });
  app.get("/health/ready", async (_request, response) => {
    try {
      await databaseHealthCheck();
      response.status(200).json({ data: { status: "ready", database: "ok" } });
    } catch (error: unknown) {
      logger.warn({
        requestId: response.locals.requestId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      }, "Database readiness check failed");
      response.status(503).json({
        error: { code: "DATABASE_UNAVAILABLE", message: "Database is not ready" },
        requestId: response.locals.requestId,
      });
    }
  });

  app.use("/api/analyses", createAnalysisRouter(analysisService));
  app.use("/api", createDocumentRouter(documentService, storage, dependencies.documentProcessingService));

  app.use((_request, response) => {
    response.status(404).json({
      error: { code: "NOT_FOUND", message: "The requested resource was not found" },
      requestId: response.locals.requestId,
    });
  });

  app.use(((error: unknown, _request, response, _next) => {
    if (error instanceof AppError) {
      response.status(error.statusCode).json({
        error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) },
        requestId: response.locals.requestId ?? randomUUID(),
      });
      return;
    }

    if (error instanceof multer.MulterError) {
      const tooLarge = ["LIMIT_FILE_SIZE", "LIMIT_FILE_COUNT", "LIMIT_PART_COUNT"].includes(error.code)
        || (error.code === "LIMIT_UNEXPECTED_FILE" && error.field === "files");
      response.status(tooLarge ? 413 : 400).json({
        error: {
          code: tooLarge ? "UPLOAD_LIMIT_EXCEEDED" : "INVALID_MULTIPART_REQUEST",
          message: tooLarge ? "The upload exceeds configured file or request limits" : "Invalid multipart upload",
        },
        requestId: response.locals.requestId ?? randomUUID(),
      });
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      const statusCode = error.code === "P2025" ? 404
        : ["P2002", "P2003", "P2004"].includes(error.code) ? 409
          : ["P1000", "P1001", "P1002", "P1017"].includes(error.code) ? 503 : 500;
      const code = statusCode === 404 ? "NOT_FOUND"
        : statusCode === 409 ? "DATABASE_CONSTRAINT_ERROR"
          : statusCode === 503 ? "DATABASE_UNAVAILABLE" : "DATABASE_ERROR";
      logger.error({ requestId: response.locals.requestId, prismaCode: error.code }, "Database request failed");
      response.status(statusCode).json({
        error: { code, message: statusCode === 503 ? "The database is not available" : "The database request failed" },
        requestId: response.locals.requestId ?? randomUUID(),
      });
      return;
    }

    if (error instanceof Prisma.PrismaClientInitializationError) {
      logger.error({ requestId: response.locals.requestId, errorName: error.name }, "Database initialization failed");
      response.status(503).json({
        error: { code: "DATABASE_UNAVAILABLE", message: "The database is not available" },
        requestId: response.locals.requestId ?? randomUUID(),
      });
      return;
    }

    if (isJsonParserError(error)) {
      response.status(400).json({
        error: { code: "INVALID_JSON", message: "The request body must be valid JSON" },
        requestId: response.locals.requestId ?? randomUUID(),
      });
      return;
    }

    logger.error({
      requestId: response.locals.requestId,
      errorName: error instanceof Error ? error.name : "UnknownError",
    }, "Unhandled request error");
    response.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
      requestId: response.locals.requestId ?? randomUUID(),
    });
  }) satisfies ErrorRequestHandler);

  return app;
}

function isJsonParserError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "type" in error && error.type === "entity.parse.failed";
}
