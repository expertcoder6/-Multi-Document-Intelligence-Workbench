import { Prisma, type Analysis, type PrismaClient } from "@prisma/client";
import type { AnalysisListQuery, CreateAnalysisInput } from "../validators/analysis-validator";
import { prisma } from "../db/prisma";

export class AnalysisRepository {
  public constructor(private readonly client: PrismaClient = prisma) {}

  public create(input: CreateAnalysisInput): Promise<Analysis> {
    return this.client.analysis.create({
      data: {
        title: input.title,
        userPrompt: input.userPrompt,
        analysisMode: input.analysisMode,
      },
    });
  }

  public exists(id: string): Promise<{ id: string } | null> {
    return this.client.analysis.findUnique({ where: { id }, select: { id: true } });
  }

  public async list(query: AnalysisListQuery): Promise<{ analyses: Analysis[]; total: number }> {
    const skip = (query.page - 1) * query.limit;
    const orderBy = { [query.sortBy]: query.sortOrder } satisfies Prisma.AnalysisOrderByWithRelationInput;
    const where: Prisma.AnalysisWhereInput = query.status ? { status: query.status } : {};
    const [analyses, total] = await Promise.all([
      this.client.analysis.findMany({ where, skip, take: query.limit, orderBy }),
      this.client.analysis.count({ where }),
    ]);
    return { analyses, total };
  }

  public findDetails(id: string): Promise<AnalysisWithDocuments | null> {
    return this.client.analysis.findUnique({
      where: { id },
      include: {
        documents: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            originalName: true,
            mimeType: true,
            fileSize: true,
            processingStatus: true,
            pageCount: true,
            extractionError: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });
  }

  public findStoragePaths(id: string): Promise<{ id: string; documents: { storagePath: string }[] } | null> {
    return this.client.analysis.findUnique({
      where: { id },
      select: { id: true, documents: { select: { storagePath: true } } },
    });
  }

  public delete(id: string): Promise<Analysis> {
    return this.client.analysis.delete({ where: { id } });
  }
}

export type AnalysisWithDocuments = Prisma.AnalysisGetPayload<{
  include: {
    documents: {
      orderBy: { createdAt: "asc" };
      select: {
        id: true;
        originalName: true;
        mimeType: true;
        fileSize: true;
        processingStatus: true;
        pageCount: true;
        extractionError: true;
        createdAt: true;
        updatedAt: true;
      };
    };
  };
}>;
