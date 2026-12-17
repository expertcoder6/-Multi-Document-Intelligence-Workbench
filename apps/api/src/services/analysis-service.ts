import type { AnalysisMode } from "@prisma/client";
import pino from "pino";
import { env } from "../config/env";
import { AppError } from "../errors/app-error";
import { AnalysisRepository } from "../repositories/analysis-repository";
import { LocalDocumentStorage, type StagedDeletion } from "../storage/local-document-storage";
import type { AnalysisListQuery, CreateAnalysisInput } from "../validators/analysis-validator";

const logger = pino({ level: env.LOG_LEVEL });

export class AnalysisService {
  public constructor(
    private readonly repository = new AnalysisRepository(),
    private readonly storage = new LocalDocumentStorage(),
  ) {}

  public async create(input: CreateAnalysisInput): Promise<{ id: string }> {
    const analysis = await this.repository.create(input);
    return { id: analysis.id };
  }

  public async list(query: AnalysisListQuery): Promise<{
    data: AnalysisHistoryItem[];
    meta: { page: number; limit: number; total: number; totalPages: number; sortBy: string; sortOrder: string };
  }> {
    const { analyses, total } = await this.repository.list(query);
    return {
      data: analyses.map(({ id, title, status, analysisMode, createdAt, updatedAt }) => ({
        id, title, status, analysisMode, createdAt, updatedAt,
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
      },
    };
  }

  public async get(id: string): Promise<AnalysisDetail> {
    const analysis = await this.repository.findDetails(id);
    if (!analysis) throw new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis was not found");
    return {
      id: analysis.id,
      title: analysis.title,
      userPrompt: analysis.userPrompt,
      status: analysis.status,
      analysisMode: analysis.analysisMode satisfies AnalysisMode,
      createdAt: analysis.createdAt,
      updatedAt: analysis.updatedAt,
      documents: analysis.documents.map((document) => ({
        id: document.id,
        originalName: document.originalName,
        mimeType: document.mimeType,
        fileSize: document.fileSize.toString(),
        processingStatus: document.processingStatus,
        pageCount: document.pageCount,
        extractionError: document.extractionError ? "Document extraction failed" : null,
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
      })),
    };
  }

  public async delete(id: string): Promise<{ id: string; deleted: true; filesPendingCleanup: number }> {
    const analysis = await this.repository.findStoragePaths(id);
    if (!analysis) throw new AppError(404, "ANALYSIS_NOT_FOUND", "Analysis was not found");

    const staged: StagedDeletion[] = [];
    try {
      for (const document of analysis.documents) {
        const deletion = await this.storage.stageForDeletion(document.storagePath);
        if (deletion) staged.push(deletion);
      }
      await this.repository.delete(id);
    } catch (error: unknown) {
      await this.restoreFiles(staged);
      throw error;
    }

    let filesPendingCleanup = 0;
    for (const deletion of staged) {
      try {
        await this.storage.finalizeDeletion(deletion);
      } catch (error: unknown) {
        filesPendingCleanup += 1;
        logger.error({ errorName: error instanceof Error ? error.name : "UnknownError" },
          "Deleted analysis left a private file pending cleanup");
      }
    }
    return { id, deleted: true, filesPendingCleanup };
  }

  private async restoreFiles(staged: readonly StagedDeletion[]): Promise<void> {
    const failures: unknown[] = [];
    for (const deletion of [...staged].reverse()) {
      try {
        await this.storage.restoreDeletion(deletion);
      } catch (error: unknown) {
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      throw new AppError(500, "STORAGE_ROLLBACK_FAILED", "A failed database operation could not restore stored files");
    }
  }
}

export interface AnalysisHistoryItem {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly analysisMode: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AnalysisDetail extends AnalysisHistoryItem {
  readonly userPrompt: string;
  readonly documents: readonly {
    readonly id: string;
    readonly originalName: string;
    readonly mimeType: string;
    readonly fileSize: string;
    readonly processingStatus: string;
    readonly pageCount: number | null;
    readonly extractionError: string | null;
    readonly createdAt: Date;
    readonly updatedAt: Date;
  }[];
}
