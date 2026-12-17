import { DocumentProcessingError, assertReadable, normalizeText, type DocumentProcessor, type ProcessorOutput } from "./document-processor";

const decoder = new TextDecoder("utf-8", { fatal: true });

export class TxtProcessor implements DocumentProcessor {
  public readonly format = "txt" as const;

  public async process(buffer: Buffer): Promise<ProcessorOutput> {
    let text: string;
    try {
      text = normalizeText(decoder.decode(buffer));
    } catch {
      throw new DocumentProcessingError("INVALID_ENCODING", "The text file must use valid UTF-8 encoding");
    }
    const segments = [{ content: text, pageNumber: null, sourceMetadata: { section: "text" } }];
    assertReadable(segments);
    return { format: this.format, pageCount: null, segments };
  }
}
