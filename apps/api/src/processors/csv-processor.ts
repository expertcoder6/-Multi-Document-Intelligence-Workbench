import { parse } from "csv-parse/sync";
import { DocumentProcessingError, assertReadable, normalizeText, type DocumentProcessor, type ProcessorOutput } from "./document-processor";

export class CsvProcessor implements DocumentProcessor {
  public readonly format = "csv" as const;

  public async process(buffer: Buffer): Promise<ProcessorOutput> {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/u, "");
    } catch {
      throw new DocumentProcessingError("INVALID_ENCODING", "The CSV file must use valid UTF-8 encoding");
    }
    let records: string[][];
    try {
      records = parse(text, { bom: true, skip_empty_lines: true, relax_column_count: false, trim: true }) as string[][];
    } catch {
      throw new DocumentProcessingError("MALFORMED_CSV", "The CSV rows are malformed or have inconsistent column counts");
    }
    if (records.length < 2) throw new DocumentProcessingError("CSV_HEADER_OR_ROWS_MISSING", "The CSV must include a header and at least one data row");
    const headers = records[0]?.map((header, index) => header || `Column ${index + 1}`) ?? [];
    if (headers.length === 0 || headers.every((header) => !header.trim())) {
      throw new DocumentProcessingError("CSV_HEADER_MISSING", "The CSV must include a header row");
    }
    const segments = records.slice(1).map((row, index) => {
      const labeled = headers.map((header, column) => `${header}: ${row[column] ?? ""}`).join("\n");
      return {
        content: normalizeText(labeled),
        pageNumber: null,
        sourceMetadata: { rowNumber: index + 2, headers: headers.join(" | ") },
      };
    });
    assertReadable(segments);
    return { format: this.format, pageCount: null, segments };
  }
}
