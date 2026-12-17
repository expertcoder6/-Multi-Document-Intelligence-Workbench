import { DocumentProcessingError, normalizeText, type DocumentProcessor, type ExtractedSegment, type ProcessorOutput } from "./document-processor";
import { parsePdfPages } from "./pdf-parser";

export class PdfProcessor implements DocumentProcessor {
  public readonly format = "pdf" as const;

  public constructor(private readonly parser: typeof parsePdfPages = parsePdfPages) {}

  public async process(buffer: Buffer): Promise<ProcessorOutput> {
    const segments: ExtractedSegment[] = [];
    try {
      const parsed = await this.parser(buffer);
      if (parsed.pageCount < 1) throw new DocumentProcessingError("PDF_UNREADABLE", "The PDF contains no readable pages");
      for (const page of parsed.pages) {
        segments.push({ content: normalizeText(page.text), pageNumber: page.pageNumber, sourceMetadata: { pageNumber: page.pageNumber } });
      }
      if (!segments.some((segment) => segment.content.length > 0)) {
        throw new DocumentProcessingError("PDF_EMPTY", "The PDF has no extractable text; scanned PDFs require OCR");
      }
      return { format: this.format, pageCount: parsed.pageCount, segments };
    } catch (error: unknown) {
      if (error instanceof DocumentProcessingError) throw error;
      const message = error instanceof Error ? error.message : "PDF parser failed";
      if (/password|encrypted|encryption/iu.test(message)) {
        throw new DocumentProcessingError("PDF_PASSWORD_PROTECTED", "The PDF is encrypted or password protected");
      }
      throw new DocumentProcessingError("PDF_CORRUPTED", "The PDF is damaged or could not be read");
    }
  }
}
