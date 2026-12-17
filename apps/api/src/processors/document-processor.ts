export type DocumentFormat = "pdf" | "txt" | "csv";

export interface ExtractedSegment {
  readonly content: string;
  readonly pageNumber: number | null;
  readonly sourceMetadata: Record<string, string | number | boolean | null>;
}

export interface ProcessorOutput {
  readonly format: DocumentFormat;
  readonly pageCount: number | null;
  readonly segments: readonly ExtractedSegment[];
}

export interface DocumentProcessor {
  readonly format: DocumentFormat;
  process(buffer: Buffer): Promise<ProcessorOutput>;
}

export class DocumentProcessingError extends Error {
  public constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "DocumentProcessingError";
  }
}

export function normalizeText(text: string): string {
  return text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/gu, "").trim();
}

export function assertReadable(segments: readonly ExtractedSegment[]): void {
  if (!segments.some((segment) => segment.content.trim().length > 0)) {
    throw new DocumentProcessingError("EMPTY_DOCUMENT", "No readable text was found in this document");
  }
}
