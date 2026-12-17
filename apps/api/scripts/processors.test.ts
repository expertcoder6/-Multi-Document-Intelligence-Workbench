import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { chunkSegments } from "../src/processors/chunk-document";
import { CsvProcessor } from "../src/processors/csv-processor";
import { DocumentProcessingError } from "../src/processors/document-processor";
import { PdfProcessor } from "../src/processors/pdf-processor";
import { parsePdfPages } from "../src/processors/pdf-parser";
import { TxtProcessor } from "../src/processors/txt-processor";

test("PDF extraction returns page-level content and page count", async () => {
  const pdf = await readFile(path.resolve("scripts/fixtures/synthetic/pages.pdf"));
  const output = await new PdfProcessor().process(pdf);
  assert.equal(output.pageCount, 2);
  assert.equal(output.segments.length, 2);
  assert.match(output.segments[0]?.content ?? "", /Synthetic PDF page one/u);
  assert.equal(output.segments[0]?.pageNumber, 1);
  assert.match(output.segments[1]?.content ?? "", /Synthetic PDF page two/u);
  assert.equal(output.segments[1]?.pageNumber, 2);
});

test("PDF extraction reports empty, encrypted, and corrupt documents", async () => {
  const emptyParser = (async () => ({ pageCount: 1, pages: [{ pageNumber: 1, text: "" }] })) as typeof parsePdfPages;
  await assert.rejects(new PdfProcessor(emptyParser).process(Buffer.from("empty")), (error: unknown) =>
    error instanceof DocumentProcessingError && error.code === "PDF_EMPTY");
  const encryptedParser = (async () => { throw new Error("Password required for encrypted PDF"); }) as typeof parsePdfPages;
  await assert.rejects(new PdfProcessor(encryptedParser).process(Buffer.from("pdf")), (error: unknown) =>
    error instanceof DocumentProcessingError && error.code === "PDF_PASSWORD_PROTECTED");
  await assert.rejects(new PdfProcessor().process(Buffer.from("not a PDF")), (error: unknown) =>
    error instanceof DocumentProcessingError && error.code === "PDF_CORRUPTED");
});

test("TXT extraction validates UTF-8 and normalizes line endings", async () => {
  const output = await new TxtProcessor().process(Buffer.from("alpha\r\nbeta\rgamma\n", "utf8"));
  assert.equal(output.segments[0]?.content, "alpha\nbeta\ngamma");
  await assert.rejects(new TxtProcessor().process(Buffer.from([0xc3, 0x28])), (error: unknown) =>
    error instanceof DocumentProcessingError && error.code === "INVALID_ENCODING");
  await assert.rejects(new TxtProcessor().process(Buffer.from("  \n")), (error: unknown) =>
    error instanceof DocumentProcessingError && error.code === "EMPTY_DOCUMENT");
});

test("CSV extraction preserves headers and labeled row values", async () => {
  const output = await new CsvProcessor().process(Buffer.from('Name,Note\nAda,"Needs, review"\nLin,Ready\n'));
  assert.equal(output.segments.length, 2);
  assert.match(output.segments[0]?.content ?? "", /Name: Ada\nNote: Needs, review/u);
  assert.equal(output.segments[0]?.sourceMetadata.rowNumber, 2);
  assert.match(output.segments[1]?.content ?? "", /Name: Lin\nNote: Ready/u);
});

test("CSV extraction reports malformed rows and invalid encoding", async () => {
  await assert.rejects(new CsvProcessor().process(Buffer.from('a,b\n1,"unterminated\n')),
    (error: unknown) => error instanceof DocumentProcessingError && error.code === "MALFORMED_CSV");
  await assert.rejects(new CsvProcessor().process(Buffer.from([0xc3, 0x28])),
    (error: unknown) => error instanceof DocumentProcessingError && error.code === "INVALID_ENCODING");
});

test("chunking preserves document boundaries, page references, and CSV row boundaries", () => {
  const chunks = chunkSegments([
    { content: "Page one", pageNumber: 1, sourceMetadata: { pageNumber: 1 } },
    { content: "Page two", pageNumber: 2, sourceMetadata: { pageNumber: 2 } },
    { content: "Name: Ada\nAmount: 10", pageNumber: null, sourceMetadata: { rowNumber: 2 } },
  ], 24, 4);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => !chunk.content.includes("Page two\n\nName: Ada")));
  const rowChunk = chunks.find((chunk) => chunk.content.includes("Name: Ada"));
  assert.match(rowChunk?.content ?? "", /Name: Ada\nAmount: 10/u);
  assert.equal(chunks[0]?.pageStart, 1);
  assert.equal(chunks[0]?.pageEnd, 2);
  assert.deepEqual(chunks.map((chunk) => chunk.chunkIndex), chunks.map((_chunk, index) => index));
});

test("PDF extraction remains stable after TXT and CSV parsing", async () => {
  await new TxtProcessor().process(Buffer.from("preceding text"));
  await new CsvProcessor().process(Buffer.from("name,value\nalpha,1"));
  const pdf = await readFile(path.resolve("scripts/fixtures/synthetic/pages.pdf"));
  const output = await new PdfProcessor().process(pdf);
  assert.equal(output.pageCount, 2);
});

test("PDF extraction supports the established REST PDF fixture", async () => {
  const encoded = await readFile(path.resolve("scripts/fixtures/valid.pdf.base64"), "utf8");
  const output = await new PdfProcessor().process(Buffer.from(encoded.trim(), "base64"));
  assert.equal(output.pageCount, 1);
  assert.match(output.segments[0]?.content ?? "", /Valid PDF upload/u);
});

