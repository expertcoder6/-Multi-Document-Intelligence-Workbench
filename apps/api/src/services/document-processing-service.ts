import { DocumentProcessingStatus, type Prisma } from "@prisma/client";
import { env } from "../config/env";
import pino from "pino";
import { AppError } from "../errors/app-error";
import { chunkSegments } from "../processors/chunk-document";
import { CsvProcessor } from "../processors/csv-processor";
import { DocumentProcessingError, normalizeText, type DocumentProcessor, type DocumentFormat } from "../processors/document-processor";
import { PdfProcessor } from "../processors/pdf-processor";
import { TxtProcessor } from "../processors/txt-processor";
import { DocumentRepository, type ProcessingDocument } from "../repositories/document-repository";
import { LocalDocumentStorage } from "../storage/local-document-storage";

const processors: Readonly<Record<DocumentFormat, DocumentProcessor>> = {
  pdf: new PdfProcessor(),
  txt: new TxtProcessor(),
  csv: new CsvProcessor(),
};
const logger = pino({ level: env.LOG_LEVEL });

export class DocumentProcessingService {
  public constructor(
    private readonly repository: Pick<DocumentRepository, "analysisExists" | "findForProcessing" | "setProcessingStatus" | "saveExtraction"> = new DocumentRepository(),
    private readonly storage: Pick<LocalDocumentStorage, "readDocument"> = new LocalDocumentStorage(),
    private readonly processorMap: Readonly<Record<DocumentFormat, DocumentProcessor>> = processors,
  ) {}

  public async processAnalysis(analysisId: string): Promise<readonly ProcessedDocumentResult[]> {
    if (!await this.repository.analysisExists(analysisId)) {
      throw new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis was not found");
    }
    const documents = await this.repository.findForProcessing(analysisId);
    const results: ProcessedDocumentResult[] = [];
    // Work serially so memory usage is bounded to one upload at a time.
    for (const document of documents) {
      if (document.processingStatus === DocumentProcessingStatus.COMPLETED) {
        results.push({ id: document.id, originalName: document.originalName, status: "skipped", reason: "ALREADY_PROCESSED" });
        continue;
      }
      results.push(await this.processOne(document));
    }
    return results;
  }

  private async processOne(document: ProcessingDocument): Promise<ProcessedDocumentResult> {
    await this.repository.setProcessingStatus(document.id, DocumentProcessingStatus.PROCESSING, null);
    try {
      const format = identifyFormat(document.mimeType, document.originalName);
      const processor = this.processorMap[format];
      const output = await processor.process(await this.storage.readDocument(document.storagePath));
      const normalizedSegments = output.segments.map((segment) => ({ ...segment, content: normalizeText(segment.content) }));
      const extractedText = normalizedSegments.map((segment) => segment.content).filter(Boolean).join("\n\n");
      const chunks = chunkSegments(normalizedSegments, env.DOCUMENT_CHUNK_SIZE, env.DOCUMENT_CHUNK_OVERLAP);
      if (!extractedText || chunks.length === 0) throw new DocumentProcessingError("EMPTY_DOCUMENT", "No readable text was found in this document");
      await this.repository.saveExtraction({
        id: document.id,
        extractedText,
        pageCount: output.pageCount,
        chunks: chunks.map((chunk) => ({ ...chunk, metadata: chunk.metadata as unknown as Prisma.InputJsonValue })),
      });
      return { id: document.id, originalName: document.originalName, status: "completed", chunkCount: chunks.length, pageCount: output.pageCount };
    } catch (error: unknown) {
      const code = error instanceof DocumentProcessingError ? error.code : "EXTRACTION_FAILED";
      const message = error instanceof DocumentProcessingError ? error.message : "The document could not be processed";
      logger.error({
        documentId: document.id,
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorCode: typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined,
      }, "Document extraction failed");
      await this.repository.setProcessingStatus(document.id, DocumentProcessingStatus.FAILED, `${code}: ${message}`);
      return { id: document.id, originalName: document.originalName, status: "failed", error: { code, message } };
    }
  }
}

export type ProcessedDocumentResult =
  | { readonly id: string; readonly originalName: string; readonly status: "completed"; readonly chunkCount: number; readonly pageCount: number | null }
  | { readonly id: string; readonly originalName: string; readonly status: "skipped"; readonly reason: string }
  | { readonly id: string; readonly originalName: string; readonly status: "failed"; readonly error: { readonly code: string; readonly message: string } };

export interface DocumentProcessingStatusResponse {
  readonly id: string;
  readonly originalName: string;
  readonly status: DocumentProcessingStatus;
  readonly pageCount: number | null;
  readonly extractionError: string | null;
}

export async function getProcessingStatus(
  analysisId: string,
  repository: Pick<DocumentRepository, "analysisExists" | "listByAnalysis"> = new DocumentRepository(),
): Promise<readonly DocumentProcessingStatusResponse[]> {
  if (!await repository.analysisExists(analysisId)) throw new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis was not found");
  const documents = await repository.listByAnalysis(analysisId);
  return documents.map((document) => ({
    id: document.id,
    originalName: document.originalName,
    status: document.processingStatus,
    pageCount: document.pageCount,
    extractionError: document.extractionError,
  }));
}

function identifyFormat(mimeType: string, originalName: string): DocumentFormat {
  const extension = originalName.toLowerCase().split(".").pop();
  if (mimeType === "application/pdf" && extension === "pdf") return "pdf";
  if (mimeType === "text/plain" && extension === "txt") return "txt";
  if (mimeType === "text/csv" && extension === "csv") return "csv";
  throw new DocumentProcessingError("UNSUPPORTED_FORMAT", "This document format is not supported for text extraction");
}
