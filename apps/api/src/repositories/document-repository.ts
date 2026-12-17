import type { Document, DocumentProcessingStatus, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../db/prisma";
import { DocumentLimitError } from "../errors/app-error";

export interface CreateDocumentRecord {
  readonly analysisId: string;
  readonly originalName: string;
  readonly storedName: string;
  readonly mimeType: string;
  readonly fileSize: number;
  readonly storagePath: string;
  readonly pageCount: number | null;
}

export class DocumentRepository {
  public constructor(private readonly client: PrismaClient = prisma) {}

  public analysisExists(analysisId: string): Promise<{ id: string } | null> {
    return this.client.analysis.findUnique({ where: { id: analysisId }, select: { id: true } });
  }

  public create(input: CreateDocumentRecord, maxDocuments: number): Promise<Document> {
    return this.client.$transaction(async (transaction) => {
      // Update the parent row to serialize concurrent uploads for this analysis.
      await transaction.analysis.update({ where: { id: input.analysisId }, data: { updatedAt: new Date() } });
      const existingCount = await transaction.document.count({ where: { analysisId: input.analysisId } });
      if (existingCount >= maxDocuments) throw new DocumentLimitError();

      return transaction.document.create({
        data: {
          analysisId: input.analysisId,
          originalName: input.originalName,
          storedName: input.storedName,
          mimeType: input.mimeType,
          fileSize: BigInt(input.fileSize),
          storagePath: input.storagePath,
          pageCount: input.pageCount,
        },
      });
    });
  }

  public countByAnalysis(analysisId: string): Promise<number> {
    return this.client.document.count({ where: { analysisId } });
  }

  public listByAnalysis(analysisId: string): Promise<DocumentMetadata[]> {
    return this.client.document.findMany({
      where: { analysisId },
      orderBy: { createdAt: "asc" },
      select: documentMetadataSelection,
    });
  }

  public findById(id: string): Promise<DocumentMetadata | null> {
    return this.client.document.findUnique({ where: { id }, select: documentMetadataSelection });
  }

  public findForDelete(id: string): Promise<Pick<Document, "id" | "analysisId" | "storagePath"> | null> {
    return this.client.document.findUnique({ where: { id }, select: { id: true, analysisId: true, storagePath: true } });
  }

  public delete(id: string): Promise<Document> {
    return this.client.document.delete({ where: { id } });
  }

  public findForProcessing(analysisId: string): Promise<ProcessingDocument[]> {
    return this.client.document.findMany({
      where: { analysisId },
      orderBy: { createdAt: "asc" },
      select: { id: true, analysisId: true, originalName: true, mimeType: true, storagePath: true, processingStatus: true },
    });
  }

  public setProcessingStatus(id: string, status: DocumentProcessingStatus, extractionError: string | null): Promise<void> {
    return this.client.document.update({ where: { id }, data: { processingStatus: status, extractionError } }).then(() => undefined);
  }

  public saveExtraction(input: {
    readonly id: string;
    readonly extractedText: string;
    readonly pageCount: number | null;
    readonly chunks: {
      readonly chunkIndex: number;
      readonly content: string;
      readonly tokenEstimate: number;
      readonly pageStart: number | null;
      readonly pageEnd: number | null;
      readonly metadata: Prisma.InputJsonValue;
    }[];
  }): Promise<void> {
    return this.client.$transaction(async (transaction) => {
      await transaction.documentChunk.deleteMany({ where: { documentId: input.id } });
      await transaction.document.update({
        where: { id: input.id },
        data: {
          extractedText: input.extractedText,
          pageCount: input.pageCount,
          extractionError: null,
          processingStatus: "COMPLETED",
          chunks: { createMany: { data: input.chunks } },
        },
      });
    });
  }
}

export interface ProcessingDocument {
  readonly id: string;
  readonly analysisId: string;
  readonly originalName: string;
  readonly mimeType: string;
  readonly storagePath: string;
  readonly processingStatus: DocumentProcessingStatus;
}

const documentMetadataSelection = {
  id: true,
  analysisId: true,
  originalName: true,
  storedName: true,
  mimeType: true,
  fileSize: true,
  processingStatus: true,
  pageCount: true,
  extractionError: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DocumentSelect;

export type DocumentMetadata = Prisma.DocumentGetPayload<{ select: typeof documentMetadataSelection }>;
