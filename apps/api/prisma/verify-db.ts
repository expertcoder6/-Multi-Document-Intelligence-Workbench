import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "../src/db/prisma";

const seedAnalysisId = "5c1cc905-7491-4c90-a72f-5d197727ebd2";

async function verifySeedRelationships(): Promise<void> {
  const analysis = await prisma.analysis.findUnique({
    where: { id: seedAnalysisId },
    include: {
      documents: { include: { chunks: true } },
      findings: { include: { sources: true } },
      results: true,
      runs: true,
    },
  });

  assert.ok(analysis, "Synthetic seed analysis must exist");
  assert.equal(analysis.documents.length, 2, "Analysis must contain both documents");
  assert.equal(analysis.findings.length, 1, "Seed should create one discrepancy finding");
  assert.equal(analysis.findings[0]?.sources.length, 2, "Finding should cite both supporting documents");
  assert.equal(analysis.results.length, 1, "Analysis should contain its structured result");
  assert.equal(analysis.runs.length, 1, "Analysis should contain its provider run");
  assert.ok(analysis.documents.every((document) => document.chunks.length === 1));
}

async function verifyCascadeBehavior(): Promise<void> {
  const analysis = await prisma.analysis.create({
    data: {
      title: "Database cascade verification fixture",
      userPrompt: "Synthetic verification only",
      status: "COMPLETED",
      analysisMode: "COMPARISON",
      documents: {
        create: [
          {
            originalName: "cascade-primary.txt",
            storedName: "cascade-primary-fixture.txt",
            mimeType: "text/plain",
            fileSize: 10,
            storagePath: "verification/cascade-primary.txt",
            processingStatus: "COMPLETED",
            chunks: { create: [{ chunkIndex: 0, content: "Primary source", tokenEstimate: 2 }] },
          },
          {
            originalName: "cascade-support.txt",
            storedName: "cascade-support-fixture.txt",
            mimeType: "text/plain",
            fileSize: 11,
            storagePath: "verification/cascade-support.txt",
            processingStatus: "COMPLETED",
            chunks: { create: [{ chunkIndex: 0, content: "Supporting source", tokenEstimate: 2 }] },
          },
        ],
      },
      results: {
        create: [{ resultType: "CUSTOM", summary: "Cascade fixture", structuredData: { synthetic: true } }],
      },
      runs: { create: [{ provider: "mock", status: "COMPLETED" }] },
    },
    include: { documents: { include: { chunks: true } } },
  });

  const [primary, supporting] = analysis.documents;
  const primaryChunk = primary?.chunks[0];
  const supportingChunk = supporting?.chunks[0];
  assert.ok(primary && supporting && primaryChunk && supportingChunk, "Fixture documents and chunks must exist");

  const finding = await prisma.documentFinding.create({
    data: {
      analysisId: analysis.id,
      documentId: primary.id,
      category: "INSIGHT",
      title: "Synthetic cross-document finding",
      description: "This finding cites two synthetic source documents.",
    },
  });

  await prisma.findingSource.createMany({
    data: [
      {
        analysisId: analysis.id,
        findingId: finding.id,
        documentId: primary.id,
        chunkId: primaryChunk.id,
        evidenceText: primaryChunk.content,
        sourceType: "DIRECT_QUOTE",
      },
      {
        analysisId: analysis.id,
        findingId: finding.id,
        documentId: supporting.id,
        chunkId: supportingChunk.id,
        evidenceText: supportingChunk.content,
        sourceType: "SUPPORTING_CONTEXT",
      },
    ],
  });

  await prisma.document.delete({ where: { id: supporting.id } });
  assert.equal(await prisma.findingSource.count({ where: { findingId: finding.id } }), 1,
    "Deleting a supporting document must cascade its source link only");
  assert.equal(await prisma.documentFinding.count({ where: { id: finding.id } }), 1,
    "Finding must survive while its primary document remains");

  await prisma.analysis.delete({ where: { id: analysis.id } });
  const [documents, chunks, findings, sources, results, runs] = await Promise.all([
    prisma.document.count({ where: { analysisId: analysis.id } }),
    prisma.documentChunk.count({ where: { document: { analysisId: analysis.id } } }),
    prisma.documentFinding.count({ where: { analysisId: analysis.id } }),
    prisma.findingSource.count({ where: { analysisId: analysis.id } }),
    prisma.analysisResult.count({ where: { analysisId: analysis.id } }),
    prisma.analysisRun.count({ where: { analysisId: analysis.id } }),
  ]);
  assert.deepEqual([documents, chunks, findings, sources, results, runs], [0, 0, 0, 0, 0, 0],
    "Deleting an analysis must cascade through all dependent records");
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Database verification fixtures are disabled in production");
  }

  await prisma.$connect();
  assert.equal(await prisma.analysis.count({ where: { id: seedAnalysisId } }), 1,
    "Prisma must connect and read from the migrated analysis table");
  await verifySeedRelationships();
  await verifyCascadeBehavior();
  console.info("Database connectivity, relationships, and cascades verified");
}

main()
  .catch((error: unknown) => {
    console.error("Database verification failed", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
