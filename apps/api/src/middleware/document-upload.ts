import multer from "multer";
import type { RequestHandler } from "express";
import { env } from "../config/env";
import { AppError } from "../errors/app-error";
import { LocalDocumentStorage } from "../storage/local-document-storage";

export function createDocumentUploadMiddleware(storage: LocalDocumentStorage): RequestHandler {
  const upload = multer({
    storage: multer.diskStorage(storage.diskStorageOptions()),
    limits: {
      fileSize: env.MAX_UPLOAD_FILE_SIZE_BYTES,
      files: env.MAX_DOCUMENTS_PER_ANALYSIS,
      fields: 0,
      parts: env.MAX_DOCUMENTS_PER_ANALYSIS,
      fieldNameSize: 100,
      headerPairs: 1000,
    },
  }).array("files", env.MAX_DOCUMENTS_PER_ANALYSIS);

  return (request, response, next) => {
    void storage.ensureDirectories()
      .then(() => {
        upload(request, response, (error: unknown) => {
          if (error) {
            next(error);
            return;
          }

          const files = request.files;
          if (Array.isArray(files)) {
            void Promise.all(files.map((file) => storage.secureTemporaryFile(file.path)))
              .then(() => next())
              .catch(next);
            return;
          }
          next(new AppError(400, "FILES_REQUIRED", "Upload at least one file in the 'files' field"));
        });
      })
      .catch(next);
  };
}
