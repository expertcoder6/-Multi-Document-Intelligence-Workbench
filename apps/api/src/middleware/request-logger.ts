import type { RequestHandler } from "express";
import pino from "pino";
import { env } from "../config/env";

const logger = pino({ level: env.LOG_LEVEL });

export const requestLogger: RequestHandler = (request, response, next) => {
  const startedAt = process.hrtime.bigint();
  response.on("finish", () => {
    logger.info({
      requestId: response.locals.requestId,
      method: request.method,
      path: `${request.baseUrl}${request.path}`,
      statusCode: response.statusCode,
      durationMs: Number(process.hrtime.bigint() - startedAt) / 1_000_000,
    }, "HTTP request completed");
  });
  next();
};
