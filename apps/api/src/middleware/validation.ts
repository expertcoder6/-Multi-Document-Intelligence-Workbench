import type { RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../errors/app-error";

function validate<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  label: string,
): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, "VALIDATION_ERROR", `Invalid ${label}`, parsed.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })));
  }
  return parsed.data;
}

export function validateParams<Schema extends z.ZodType>(
  schema: Schema,
): RequestHandler {
  return (request, _response, next) => {
    try {
      request.params = validate(schema, request.params, "path parameters") as typeof request.params;
      next();
    } catch (error: unknown) {
      next(error);
    }
  };
}

export function validateQuery<Schema extends z.ZodType>(
  schema: Schema,
): RequestHandler {
  return (request, _response, next) => {
    try {
      request.query = validate(schema, request.query, "query parameters") as typeof request.query;
      next();
    } catch (error: unknown) {
      next(error);
    }
  };
}

export function validateBody<Schema extends z.ZodType>(
  schema: Schema,
): RequestHandler {
  return (request, _response, next) => {
    try {
      request.body = validate(schema, request.body, "request body");
      next();
    } catch (error: unknown) {
      next(error);
    }
  };
}
