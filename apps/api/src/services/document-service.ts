import type { Document } from "@prisma/client";
import pino from "pino";
import { env } from "../config/env";
import { AppError, DocumentLimitError, FileRejectedError } from "../errors/app-error";
import { validateUploadedFile } from "../processors/validate-upload";
import { AnalysisRepository } from "../repositories/analysis-repository";
import { DocumentRepository, type DocumentMetadata } from "../repositories/document-repository";
import { LocalDocumentStorage, type StagedDeletion } from "../storage/local-document-storage";

const logger = pino({ level: env.LOG_LEVEL });

export class DocumentService {
  public constructor(
    private readonly repository: Pick<DocumentRepository, "create" | "countByAnalysis" | "listByAnalysis" | "findById" | "findForDelete" | "delete"> = new DocumentRepository(),
    private readonly analysisRepository: Pick<AnalysisRepository, "exists"> = new AnalysisRepository(),
    private readonly storage = new LocalDocumentStorage(),
  ) {}

  public async assertAnalysisExists(analysisId: string): Promise<void> {
    if (!await this.analysisRepository.exists(analysisId)) {
      throw new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis was not found");
    }
  }

  public async upload(analysisId: string, files: readonly Express.Multer.File[]): Promise<UploadBatchResult> {
    const results: UploadFileResult[] = [];
    try {
      let remainingCapacity: number;
      try {
        remainingCapacity = Math.max(0, env.MAX_DOCUMENTS_PER_ANALYSIS - await this.repository.countByAnalysis(analysisId));
      } catch {
        throw new AppError(503, "DATABASE_UNAVAILABLE", "The document upload could not be saved");
      }

      for (const file of files) {
        const result = await this.uploadOne(analysisId, file, remainingCapacity);
        results.push(result);
        if (result.status === "uploaded") remainingCapacity -= 1;
      }
    } finally {
      await Promise.all(files.map(async (file) => {
        try {
          await this.storage.removeTemporary(file.path);
        } catch (error: unknown) {
          logger.error({ errorName: error instanceof Error ? error.name : "UnknownError" },
            "Failed to remove a temporary upload file");
        }
      }));
    }

    return {
      results,
      statusCode: results.every((result) => result.status === "uploaded")
        ? 201
        : results.some((result) => result.status === "uploaded") ? 207 : 422,
    };
  }

  public async list(analysisId: string): Promise<readonly DocumentResponse[]> {
    await this.assertAnalysisExists(analysisId);
    const documents = await this.repository.listByAnalysis(analysisId);
    return documents.map(toDocumentResponse);
  }

  public async get(id: string): Promise<DocumentResponse> {
    const document = await this.repository.findById(id);
    if (!document) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document was not found");
    return toDocumentResponse(document);
  }

  public async delete(id: string): Promise<{ id: string; deleted: true; filePendingCleanup: boolean }> {
    const document = await this.repository.findForDelete(id);
    if (!document) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document was not found");

    const staged = await this.storage.stageForDeletion(document.storagePath);
    try {
      await this.repository.delete(id);
    } catch (error: unknown) {
      if (staged) await this.restoreFile(staged);
      throw error;
    }

    if (!staged) return { id, deleted: true, filePendingCleanup: false };
    try {
      await this.storage.finalizeDeletion(staged);
      return { id, deleted: true, filePendingCleanup: false };
    } catch (error: unknown) {
      logger.error({ errorName: error instanceof Error ? error.name : "UnknownError" },
        "Deleted document left a private file pending cleanup");
      return { id, deleted: true, filePendingCleanup: true };
    }
  }

  private async uploadOne(analysisId: string, file: Express.Multer.File, remainingCapacity: number): Promise<UploadFileResult> {
    let validated;
    try {
      validated = await validateUploadedFile(file);
    } catch (error: unknown) {
      if (!(error instanceof FileRejectedError)) throw error;
      return {
        originalName: safeDisplayName(file.originalname),
        status: "rejected",
        code: error.code,
        message: error.message,
      };
    }

    if (remainingCapacity <= 0) {
      return {
        originalName: validated.displayName,
        status: "rejected",
        code: "DOCUMENT_LIMIT_EXCEEDED",
        message: "The analysis has reached its configured document limit",
      };
    }

    const stored = await this.storage.promote(file.path, validated.extension);
    let document: Document;
    try {
      document = await this.repository.create({
        analysisId,
        originalName: validated.displayName,
        storedName: stored.storedName,
        mimeType: validated.mimeType,
        fileSize: file.size,
        storagePath: stored.storagePath,
        pageCount: validated.pageCount,
      }, env.MAX_DOCUMENTS_PER_ANALYSIS);
    } catch (error: unknown) {
      await this.storage.removePromoted(stored.storagePath);
      if (error instanceof DocumentLimitError) {
        return {
          originalName: validated.displayName,
          status: "rejected",
          code: "DOCUMENT_LIMIT_EXCEEDED",
          message: "The analysis has reached its configured document limit",
        };
      }
      throw new AppError(503, "DATABASE_UNAVAILABLE", "The document could not be saved; its uploaded file was removed");
    }

    return { originalName: document.originalName, status: "uploaded", document: toDocumentResponse(document) };
  }

  private async restoreFile(staged: StagedDeletion): Promise<void> {
    try {
      await this.storage.restoreDeletion(staged);
    } catch {
      throw new AppError(500, "STORAGE_ROLLBACK_FAILED", "A failed database operation could not restore the stored file");
    }
  }
}

export type UploadFileResult =
  | { readonly originalName: string; readonly status: "uploaded"; readonly document: DocumentResponse }
  | { readonly originalName: string; readonly status: "rejected"; readonly code: string; readonly message: string };

export interface UploadBatchResult {
  readonly results: readonly UploadFileResult[];
  readonly statusCode: 201 | 207 | 422;
}

export interface DocumentResponse {
  readonly id: string;
  readonly analysisId: string;
  readonly originalName: string;
  readonly storedName: string;
  readonly mimeType: string;
  readonly fileSize: string;
  readonly processingStatus: string;
  readonly pageCount: number | null;
  readonly extractionError: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

function toDocumentResponse(document: DocumentMetadata | Document): DocumentResponse {
  return {
    id: document.id,
    analysisId: document.analysisId,
    originalName: document.originalName,
    storedName: document.storedName,
    mimeType: document.mimeType,
    fileSize: document.fileSize.toString(),
    processingStatus: document.processingStatus,
    pageCount: document.pageCount,
    extractionError: document.extractionError ? "Document extraction failed" : null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function safeDisplayName(originalName: string): string {
  return originalName.replace(/\\/gu, "/").split("/").pop()?.slice(0, 255) || "unnamed-document";
}
