-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('DRAFT', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AnalysisMode" AS ENUM ('INDIVIDUAL', 'COMPARISON', 'CONSOLIDATED');

-- CreateEnum
CREATE TYPE "DocumentProcessingStatus" AS ENUM ('UPLOADED', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "FindingCategory" AS ENUM ('FACT', 'INSIGHT', 'DISCREPANCY', 'RISK', 'ACTION_ITEM', 'OTHER');

-- CreateEnum
CREATE TYPE "AnalysisResultType" AS ENUM ('DOCUMENT_SUMMARY', 'COMPARISON', 'DISCREPANCY_REPORT', 'CONSOLIDATED_FINDINGS', 'CUSTOM');

-- CreateEnum
CREATE TYPE "FindingSourceType" AS ENUM ('DIRECT_QUOTE', 'EXTRACTED_FACT', 'SUPPORTING_CONTEXT');

-- CreateEnum
CREATE TYPE "AnalysisRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Analysis" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "userPrompt" TEXT NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'DRAFT',
    "analysisMode" "AnalysisMode" NOT NULL DEFAULT 'INDIVIDUAL',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Analysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "analysisId" UUID NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "storedName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(255) NOT NULL,
    "fileSize" BIGINT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "processingStatus" "DocumentProcessingStatus" NOT NULL DEFAULT 'UPLOADED',
    "extractedText" TEXT,
    "pageCount" INTEGER,
    "extractionError" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentChunk" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "tokenEstimate" INTEGER NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentFinding" (
    "id" UUID NOT NULL,
    "analysisId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "category" "FindingCategory" NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "description" TEXT NOT NULL,
    "extractedValue" TEXT,
    "confidence" DECIMAL(5,4),
    "evidence" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisResult" (
    "id" UUID NOT NULL,
    "analysisId" UUID NOT NULL,
    "resultType" "AnalysisResultType" NOT NULL,
    "structuredData" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingSource" (
    "id" UUID NOT NULL,
    "analysisId" UUID NOT NULL,
    "findingId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "chunkId" UUID,
    "pageNumber" INTEGER,
    "evidenceText" TEXT NOT NULL,
    "sourceType" "FindingSourceType" NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindingSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisRun" (
    "id" UUID NOT NULL,
    "analysisId" UUID NOT NULL,
    "provider" VARCHAR(100) NOT NULL,
    "model" VARCHAR(150),
    "status" "AnalysisRunStatus" NOT NULL DEFAULT 'QUEUED',
    "errorMessage" TEXT,
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Analysis_status_createdAt_idx" ON "Analysis"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Analysis_analysisMode_createdAt_idx" ON "Analysis"("analysisMode", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Document_storedName_key" ON "Document"("storedName");

-- CreateIndex
CREATE UNIQUE INDEX "Document_storagePath_key" ON "Document"("storagePath");

-- CreateIndex
CREATE INDEX "Document_analysisId_processingStatus_createdAt_idx" ON "Document"("analysisId", "processingStatus", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Document_analysisId_id_key" ON "Document"("analysisId", "id");

-- CreateIndex
CREATE INDEX "DocumentChunk_documentId_createdAt_idx" ON "DocumentChunk"("documentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_documentId_chunkIndex_key" ON "DocumentChunk"("documentId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_documentId_id_key" ON "DocumentChunk"("documentId", "id");

-- CreateIndex
CREATE INDEX "DocumentFinding_analysisId_category_createdAt_idx" ON "DocumentFinding"("analysisId", "category", "createdAt");

-- CreateIndex
CREATE INDEX "DocumentFinding_documentId_createdAt_idx" ON "DocumentFinding"("documentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentFinding_analysisId_id_key" ON "DocumentFinding"("analysisId", "id");

-- CreateIndex
CREATE INDEX "AnalysisResult_analysisId_resultType_createdAt_idx" ON "AnalysisResult"("analysisId", "resultType", "createdAt");

-- CreateIndex
CREATE INDEX "FindingSource_findingId_idx" ON "FindingSource"("findingId");

-- CreateIndex
CREATE INDEX "FindingSource_documentId_pageNumber_idx" ON "FindingSource"("documentId", "pageNumber");

-- CreateIndex
CREATE INDEX "FindingSource_chunkId_idx" ON "FindingSource"("chunkId");

-- CreateIndex
CREATE INDEX "AnalysisRun_analysisId_createdAt_idx" ON "AnalysisRun"("analysisId", "createdAt");

-- CreateIndex
CREATE INDEX "AnalysisRun_status_createdAt_idx" ON "AnalysisRun"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentFinding" ADD CONSTRAINT "DocumentFinding_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentFinding" ADD CONSTRAINT "DocumentFinding_analysisId_documentId_fkey" FOREIGN KEY ("analysisId", "documentId") REFERENCES "Document"("analysisId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisResult" ADD CONSTRAINT "AnalysisResult_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingSource" ADD CONSTRAINT "FindingSource_analysisId_findingId_fkey" FOREIGN KEY ("analysisId", "findingId") REFERENCES "DocumentFinding"("analysisId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingSource" ADD CONSTRAINT "FindingSource_analysisId_documentId_fkey" FOREIGN KEY ("analysisId", "documentId") REFERENCES "Document"("analysisId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingSource" ADD CONSTRAINT "FindingSource_documentId_chunkId_fkey" FOREIGN KEY ("documentId", "chunkId") REFERENCES "DocumentChunk"("documentId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisRun" ADD CONSTRAINT "AnalysisRun_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "Analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

