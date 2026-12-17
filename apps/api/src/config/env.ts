import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  STORAGE_DIR: z.string().min(1).default("./storage"),
  MAX_UPLOAD_FILE_SIZE_BYTES: z.coerce.number().int().positive().max(100 * 1024 * 1024).default(20 * 1024 * 1024),
  MAX_DOCUMENTS_PER_ANALYSIS: z.coerce.number().int().positive().max(50).default(10),
  DOCUMENT_CHUNK_SIZE: z.coerce.number().int().min(256).max(20_000).default(4_000),
  DOCUMENT_CHUNK_OVERLAP: z.coerce.number().int().min(0).max(2_000).default(200),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export const env = envSchema.parse(process.env);
