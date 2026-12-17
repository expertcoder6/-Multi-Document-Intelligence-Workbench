import assert from "node:assert/strict";
import { access, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import { z } from "zod";
import { createApp } from "../src/app";
import { prisma } from "../src/db/prisma";
import { AnalysisRepository } from "../src/repositories/analysis-repository";
import { DocumentRepository, type CreateDocumentRecord } from "../src/repositories/document-repository";
import { DocumentService } from "../src/services/document-service";
import { LocalDocumentStorage } from "../src/storage/local-document-storage";
import { PdfProcessor } from "../src/processors/pdf-processor";

const idEnvelope = z.object({ data: z.object({ id: z.string().uuid() }) });
const uploadEnvelope = z.object({
  data: z.array(z.object({
    originalName: z.string(),
    status: z.enum(["uploaded", "rejected"]),
    code: z.string().optional(),
    document: z.object({ id: z.string().uuid() }).optional(),
  })),
});
const errorEnvelope = z.object({ error: z.object({ code: z.string() }), requestId: z.string() });

interface RunningServer {
  readonly server: Server;
  readonly baseUrl: string;
}

interface UploadFixture {
  readonly filename: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

async function listen(app: ReturnType<typeof createApp>): Promise<RunningServer> {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

function multipart(fixtures: readonly UploadFixture[]): FormData {
  const form = new FormData();
  for (const fixture of fixtures) {
    form.append("files", new Blob([fixture.bytes], { type: fixture.mimeType }), fixture.filename);
  }
  return form;
}

async function main(): Promise<void> {
  await prisma.$connect();
  const analysisIds: string[] = [];
  const storage = new LocalDocumentStorage(path.join(tmpdir(), `workbench-api-smoke-${randomUUID()}`));
  await storage.ensureDirectories();

  const normalServer = await listen(createApp({ storage }));
  const actualDocuments = new DocumentRepository();
  const failureDocumentRepository: Pick<DocumentRepository,
    "create" | "countByAnalysis" | "listByAnalysis" | "findById" | "findForDelete" | "delete"> = {
    create: async (_record: CreateDocumentRecord) => {
      throw new Error("Injected persistence failure");
    },
    countByAnalysis: (analysisId) => actualDocuments.countByAnalysis(analysisId),
    listByAnalysis: (analysisId) => actualDocuments.listByAnalysis(analysisId),
    findById: (id) => actualDocuments.findById(id),
    findForDelete: (id) => actualDocuments.findForDelete(id),
    delete: (id) => actualDocuments.delete(id),
  };
  const failingService = new DocumentService(failureDocumentRepository, new AnalysisRepository(), storage);
  const failingHealthServer = await listen(createApp({
    documentService: failingService,
    storage,
    databaseHealthCheck: async () => { throw new Error("Injected database outage"); },
  }));

  try {
    const baseUrl = normalServer.baseUrl;
    const invalidBodyResponse = await fetch(`${baseUrl}/api/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Missing instruction" }),
    });
    assert.equal(invalidBodyResponse.status, 400);
    assert.equal(errorEnvelope.parse(await invalidBodyResponse.json()).error.code, "VALIDATION_ERROR");

    const createdResponse = await fetch(`${baseUrl}/api/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "API verification", instruction: "Compare the supplied files." }),
    });
    assert.equal(createdResponse.status, 201);
    const analysisId = idEnvelope.parse(await createdResponse.json()).data.id;
    analysisIds.push(analysisId);

    const listResponse = await fetch(`${baseUrl}/api/analyses?page=1&limit=1&sortBy=title&sortOrder=asc`);
    assert.equal(listResponse.status, 200);
    const listBody = z.object({
      data: z.array(z.object({ id: z.string().uuid(), title: z.string() })),
      meta: z.object({ page: z.number(), limit: z.number(), total: z.number(), totalPages: z.number() }),
    }).parse(await listResponse.json());
    assert.equal(listBody.data.length, 1);
    assert.equal(listBody.meta.limit, 1);
    assert.ok(listBody.meta.total >= 1);

    const invalidSort = await fetch(`${baseUrl}/api/analyses?sortBy=storagePath`);
    assert.equal(invalidSort.status, 400);
    assert.equal((await fetch(`${baseUrl}/api/analyses/not-a-uuid`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/analyses/${randomUUID()}`)).status, 404);

    const detailResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}`);
    assert.equal(detailResponse.status, 200);
    assert.equal(z.object({ data: z.object({ documents: z.array(z.unknown()) }) })
      .parse(await detailResponse.json()).data.documents.length, 0);

    const healthResponse = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal((await healthResponse.json() as { data: { database: string } }).data.database, "ok");
    const failedHealth = await fetch(`${failingHealthServer.baseUrl}/api/health`);
    assert.equal(failedHealth.status, 503);
    assert.equal(errorEnvelope.parse(await failedHealth.json()).error.code, "DATABASE_UNAVAILABLE");

    const missingAnalysisUpload = await fetch(`${baseUrl}/api/analyses/${randomUUID()}/documents`, {
      method: "POST",
      body: multipart([{ filename: "missing.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("orphan") }]),
    });
    assert.equal(missingAnalysisUpload.status, 404);
    assert.equal((await readdir(storage.incomingPath)).length, 0);

    const validFiles = [
      { filename: "notes.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("A valid plain text document.\n") },
      { filename: "values.csv", mimeType: "text/csv", bytes: new TextEncoder().encode("name,value\nalpha,1\n") },
      { filename: "report.pdf", mimeType: "application/pdf", bytes: Buffer.from(
        (await readFile(path.join(__dirname, "fixtures", "valid.pdf.base64"), "utf8")).trim(), "base64",
      ) },
    ];
    const uploadResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart(validFiles),
    });
    const uploadPayload: unknown = await uploadResponse.json();
    assert.equal(uploadResponse.status, 201, JSON.stringify(uploadPayload));
    const uploaded = uploadEnvelope.parse(uploadPayload).data;
    assert.equal(uploaded.length, 3);
    assert.ok(uploaded.every((file) => file.status === "uploaded" && file.document));
    const documentIds = uploaded.map((file) => file.document?.id).filter((id): id is string => id !== undefined);
    assert.equal(documentIds.length, 3);
    const storedPdf = await prisma.document.findFirstOrThrow({ where: { analysisId, originalName: "report.pdf" } });
    assert.deepEqual(await readFile(storedPdf.storagePath), validFiles[2]?.bytes);
    await new PdfProcessor().process(await readFile(storedPdf.storagePath));

    const overAnalysisLimit = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "fourth.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("over the analysis limit") }]),
    });
    assert.equal(overAnalysisLimit.status, 422);
    assert.equal(uploadEnvelope.parse(await overAnalysisLimit.json()).data[0]?.code, "DOCUMENT_LIMIT_EXCEEDED");
    assert.equal(await prisma.document.count({ where: { analysisId } }), 3);

    const tooManyFiles = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart(Array.from({ length: 4 }, (_value, index) => ({
        filename: `extra-${index}.txt`,
        mimeType: "text/plain",
        bytes: new TextEncoder().encode("too many files"),
      }))),
    });
    assert.equal(tooManyFiles.status, 413);
    assert.equal((await readdir(storage.incomingPath)).length, 0);

    const documentListResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`);
    assert.equal(documentListResponse.status, 200);
    const documentList = z.object({ data: z.array(z.object({ id: z.string().uuid() })) })
      .parse(await documentListResponse.json()).data;
    assert.equal(documentList.length, 3);

    const documentResponse = await fetch(`${baseUrl}/api/documents/${documentIds[0]}`);
    assert.equal(documentResponse.status, 200);
    const documentMetadata = z.object({ data: z.object({ id: z.string().uuid(), originalName: z.string() }) })
      .parse(await documentResponse.json()).data;
    assert.equal(documentMetadata.id, documentIds[0]);

    const unsupported = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "payload.exe", mimeType: "application/octet-stream", bytes: new TextEncoder().encode("not allowed") }]),
    });
    assert.equal(unsupported.status, 422);
    assert.equal(uploadEnvelope.parse(await unsupported.json()).data[0]?.code, "UNSUPPORTED_EXTENSION");

    const invalidMime = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "notes.txt", mimeType: "application/pdf", bytes: new TextEncoder().encode("text") }]),
    });
    assert.equal(invalidMime.status, 422);
    assert.equal(uploadEnvelope.parse(await invalidMime.json()).data[0]?.code, "INVALID_MIME_TYPE");

    const malformedCsv = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "broken.csv", mimeType: "text/csv", bytes: new TextEncoder().encode('header,value\n"broken,1') }]),
    });
    assert.equal(malformedCsv.status, 422);
    assert.equal(uploadEnvelope.parse(await malformedCsv.json()).data[0]?.code, "MALFORMED_CSV");

    const malformedText = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "broken.txt", mimeType: "text/plain", bytes: new Uint8Array([0xff, 0xfe]) }]),
    });
    assert.equal(malformedText.status, 422);
    assert.equal(uploadEnvelope.parse(await malformedText.json()).data[0]?.code, "MALFORMED_TEXT");

    const malformedPdf = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "broken.pdf", mimeType: "application/pdf", bytes: new TextEncoder().encode("%PDF-1.4 broken") }]),
    });
    assert.equal(malformedPdf.status, 422);
    assert.ok(["INVALID_FILE_SIGNATURE", "MALFORMED_PDF"].includes(
      uploadEnvelope.parse(await malformedPdf.json()).data[0]?.code ?? "",
    ));

    const oversized = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "large.txt", mimeType: "text/plain", bytes: new Uint8Array(4097) }]),
    });
    assert.equal(oversized.status, 413);
    assert.equal(errorEnvelope.parse(await oversized.json()).error.code, "UPLOAD_LIMIT_EXCEEDED");
    assert.equal((await readdir(storage.incomingPath)).length, 0);

    const processResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}/process-documents`, { method: "POST" });
    const firstProcessingPayload: unknown = await processResponse.json();
    assert.equal(processResponse.status, 200, JSON.stringify(firstProcessingPayload));
    const firstProcessing = z.object({ data: z.array(z.object({ status: z.string() })) }).parse(firstProcessingPayload).data;
    assert.equal(firstProcessing.length, 3);
    assert.ok(firstProcessing.every((result) => result.status === "completed"));

    const processedDocuments = await prisma.document.findMany({ where: { analysisId }, include: { chunks: true } });
    const processedPdf = processedDocuments.find((document) => document.originalName === "report.pdf");
    const processedCsv = processedDocuments.find((document) => document.originalName === "values.csv");
    const processedTxt = processedDocuments.find((document) => document.originalName === "notes.txt");
    assert.equal(processedPdf?.pageCount, 1);
    assert.match(processedPdf?.extractedText ?? "", /Valid PDF upload/u);
    assert.ok(processedPdf?.chunks.some((chunk) => chunk.pageStart === 1 && chunk.pageEnd === 1));
    assert.match(processedCsv?.extractedText ?? "", /name: alpha\nvalue: 1/u);
    assert.equal(processedCsv?.chunks[0]?.metadata && JSON.stringify(processedCsv.chunks[0].metadata).includes("rowNumber"), true);
    assert.match(processedTxt?.extractedText ?? "", /A valid plain text document/u);

    const statusResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents/status`);
    assert.equal(statusResponse.status, 200);
    const processingStatuses = z.object({ data: z.array(z.object({ status: z.string() })) }).parse(await statusResponse.json()).data;
    assert.ok(processingStatuses.every((status) => status.status === "COMPLETED"));

    // Put an unsupported stored record before a valid document to verify one failure does not stop later work.
    await prisma.document.create({
      data: {
        id: randomUUID(), analysisId, originalName: "unsupported.bin", storedName: `${randomUUID()}.bin`,
        mimeType: "application/octet-stream", fileSize: BigInt(1), storagePath: path.join(storage.documentsPath, `${randomUUID()}.bin`),
        createdAt: new Date(Date.now() - 1_000),
      },
    });
    const trailingTemporaryPath = path.join(storage.incomingPath, randomUUID());
    const trailingBytes = new TextEncoder().encode("Processed after a failed document");
    await writeFile(trailingTemporaryPath, trailingBytes);
    const trailingStored = await storage.promote(trailingTemporaryPath, ".txt");
    await prisma.document.create({
      data: {
        analysisId, originalName: "after-failure.txt", storedName: trailingStored.storedName,
        mimeType: "text/plain", fileSize: BigInt(trailingBytes.byteLength), storagePath: trailingStored.storagePath,
      },
    });
    const mixedProcessingResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}/process-documents`, { method: "POST" });
    assert.equal(mixedProcessingResponse.status, 207);
    const mixedResults = z.object({ data: z.array(z.object({ originalName: z.string(), status: z.string(), error: z.object({ code: z.string() }).optional() })) })
      .parse(await mixedProcessingResponse.json()).data;
    assert.equal(mixedResults.find((result) => result.originalName === "unsupported.bin")?.error?.code, "UNSUPPORTED_FORMAT");
    assert.equal(mixedResults.find((result) => result.originalName === "after-failure.txt")?.status, "completed");
    const failedStatusResponse = await fetch(`${baseUrl}/api/analyses/${analysisId}/documents/status`);
    const latestStatuses = z.object({ data: z.array(z.object({ originalName: z.string(), status: z.string(), extractionError: z.string().nullable() })) })
      .parse(await failedStatusResponse.json()).data;
    assert.match(latestStatuses.find((status) => status.originalName === "unsupported.bin")?.extractionError ?? "", /UNSUPPORTED_FORMAT/u);

    const failedAnalysisResponse = await fetch(`${baseUrl}/api/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Injected DB failure", userPrompt: "Test rollback" }),
    });
    const failedAnalysisId = idEnvelope.parse(await failedAnalysisResponse.json()).data.id;
    analysisIds.push(failedAnalysisId);
    const filesBeforeFailure = await readdir(storage.documentsPath);
    const failedUpload = await fetch(`${failingHealthServer.baseUrl}/api/analyses/${failedAnalysisId}/documents`, {
      method: "POST",
      body: multipart([{ filename: "rollback.txt", mimeType: "text/plain", bytes: new TextEncoder().encode("rollback") }]),
    });
    assert.equal(failedUpload.status, 503);
    assert.equal(errorEnvelope.parse(await failedUpload.json()).error.code, "DATABASE_UNAVAILABLE");
    assert.deepEqual(await readdir(storage.documentsPath), filesBeforeFailure,
      "Failed database writes must remove the promoted file");
    assert.equal(await prisma.document.count({ where: { analysisId: failedAnalysisId } }), 0);

    const firstId = documentIds[0];
    assert.ok(firstId);
    const firstDocument = await prisma.document.findUniqueOrThrow({ where: { id: firstId } });
    await access(firstDocument.storagePath);
    const supportDocumentId = documentIds[1];
    assert.ok(supportDocumentId);
    const finding = await prisma.documentFinding.create({
      data: {
        analysisId,
        documentId: firstId,
        category: "INSIGHT",
        title: "Synthetic API verification finding",
        description: "Used to verify document deletion cascades.",
      },
    });
    await prisma.findingSource.createMany({
      data: [
        { analysisId, findingId: finding.id, documentId: firstId, evidenceText: "primary", sourceType: "DIRECT_QUOTE" },
        { analysisId, findingId: finding.id, documentId: supportDocumentId, evidenceText: "support", sourceType: "SUPPORTING_CONTEXT" },
      ],
    });

    const deletedDocumentResponse = await fetch(`${baseUrl}/api/documents/${firstId}`, { method: "DELETE" });
    assert.equal(deletedDocumentResponse.status, 200);
    assert.equal(await prisma.document.findUnique({ where: { id: firstId } }), null);
    assert.equal(await prisma.documentChunk.count({ where: { documentId: firstId } }), 0);
    assert.equal(await prisma.documentFinding.findUnique({ where: { id: finding.id } }), null);
    assert.equal(await prisma.findingSource.count({ where: { findingId: finding.id } }), 0);
    await assert.rejects(access(firstDocument.storagePath));

    const remainingDocuments = await prisma.document.findMany({ where: { analysisId }, select: { storagePath: true } });
    assert.equal(remainingDocuments.length, 4);
    const deletedAnalysis = await fetch(`${baseUrl}/api/analyses/${analysisId}`, { method: "DELETE" });
    assert.equal(deletedAnalysis.status, 200);
    assert.equal(await prisma.analysis.findUnique({ where: { id: analysisId } }), null);
    assert.equal(await prisma.document.count({ where: { analysisId } }), 0);
    for (const document of remainingDocuments) await assert.rejects(access(document.storagePath));

    const missingDocument = await fetch(`${baseUrl}/api/documents/${randomUUID()}`);
    assert.equal(missingDocument.status, 404);
    console.info("REST API endpoints, validation, upload limits, health, cleanup, and database rollback verified");
  } finally {
    await close(normalServer.server);
    await close(failingHealthServer.server);
    for (const id of analysisIds) {
      await prisma.analysis.deleteMany({ where: { id } });
    }
    await prisma.$disconnect();
    await rm(storage.rootPath, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  console.error("REST API verification failed", error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
});
