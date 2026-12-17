import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const seedAnalysisId = "5c1cc905-7491-4c90-a72f-5d197727ebd2";

async function seed(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The development seed is disabled in production");
  }

  await prisma.analysis.deleteMany({ where: { id: seedAnalysisId } });

  const analysis = await prisma.analysis.create({
    data: {
      id: seedAnalysisId,
      title: "Sample vendor agreement review",
      userPrompt: "Compare renewal terms and identify any conflicting notice periods.",
      status: "COMPLETED",
      analysisMode: "COMPARISON",
      documents: {
        create: [
          {
            originalName: "sample-agreement-a.txt",
            storedName: "seed-agreement-a.txt",
            mimeType: "text/plain",
            fileSize: 126,
            storagePath: "seed/sample-agreement-a.txt",
            processingStatus: "COMPLETED",
            extractedText: "Agreement A renews annually. Either party must give 60 days notice before the renewal date.",
            pageCount: 1,
            chunks: {
              create: [{
                chunkIndex: 0,
                content: "Either party must give 60 days notice before the renewal date.",
                tokenEstimate: 12,
                metadata: { page: 1, section: "Renewal" },
              }],
            },
          },
          {
            originalName: "sample-agreement-b.txt",
            storedName: "seed-agreement-b.txt",
            mimeType: "text/plain",
            fileSize: 112,
            storagePath: "seed/sample-agreement-b.txt",
            processingStatus: "COMPLETED",
            extractedText: "Agreement B renews annually. Written notice is required at least 90 days before renewal.",
            pageCount: 1,
            chunks: {
              create: [{
                chunkIndex: 0,
                content: "Written notice is required at least 90 days before renewal.",
                tokenEstimate: 11,
                metadata: { page: 1, section: "Renewal" },
              }],
            },
          },
        ],
      },
      results: {
        create: [{
          resultType: "DISCREPANCY_REPORT",
          summary: "The agreements specify different renewal notice periods.",
          structuredData: {
            discrepancy: { field: "renewal notice", valuesInDays: [60, 90] },
            documentsCompared: 2,
          },
        }],
      },
      runs: {
        create: [{
          provider: "mock",
          model: "synthetic-seed-v1",
          status: "COMPLETED",
          startedAt: new Date("2025-01-01T00:00:00.000Z"),
          completedAt: new Date("2025-01-01T00:00:01.000Z"),
        }],
      },
    },
    include: { documents: { include: { chunks: true } } },
  });

  const [firstDocument, secondDocument] = analysis.documents;
  const firstChunk = firstDocument?.chunks[0];
  const secondChunk = secondDocument?.chunks[0];
  if (!firstDocument || !secondDocument || !firstChunk || !secondChunk) {
    throw new Error("Seed document graph was not created as expected");
  }

  const finding = await prisma.documentFinding.create({
    data: {
      analysisId: analysis.id,
      documentId: firstDocument.id,
      category: "DISCREPANCY",
      title: "Renewal notice periods differ",
      description: "One agreement requires 60 days notice and the other requires 90 days.",
      extractedValue: "60 days vs 90 days",
      confidence: "0.9800",
      evidence: { comparison: "renewal notice period" },
    },
  });

  await prisma.findingSource.createMany({
    data: [
      {
        analysisId: analysis.id,
        findingId: finding.id,
        documentId: firstDocument.id,
        chunkId: firstChunk.id,
        pageNumber: 1,
        evidenceText: firstChunk.content,
        sourceType: "DIRECT_QUOTE",
      },
      {
        analysisId: analysis.id,
        findingId: finding.id,
        documentId: secondDocument.id,
        chunkId: secondChunk.id,
        pageNumber: 1,
        evidenceText: secondChunk.content,
        sourceType: "DIRECT_QUOTE",
      },
    ],
  });

  console.info(`Created synthetic development analysis ${analysis.id}`);
}

seed()
  .catch((error: unknown) => {
    console.error("Development seed failed", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
