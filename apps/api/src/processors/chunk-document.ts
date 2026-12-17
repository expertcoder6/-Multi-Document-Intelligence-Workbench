import type { ExtractedSegment } from "./document-processor";

export interface PreparedChunk {
  readonly chunkIndex: number;
  readonly content: string;
  readonly tokenEstimate: number;
  readonly pageStart: number | null;
  readonly pageEnd: number | null;
  readonly metadata: { readonly sources: readonly ChunkSource[] };
}

export interface ChunkSource {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly pageNumber: number | null;
  readonly sourceMetadata: Record<string, string | number | boolean | null>;
}

/** Packs whole PDF pages, text paragraphs and CSV rows. Only an individual oversized segment is split. */
export function chunkSegments(
  segments: readonly ExtractedSegment[],
  chunkSize: number,
  overlap: number,
): PreparedChunk[] {
  const safeOverlap = Math.min(overlap, Math.max(0, chunkSize - 1));
  const chunks: PreparedChunk[] = [];
  let currentText = "";
  let currentSources: ChunkSource[] = [];
  let documentOffset = 0;

  const flush = (): void => {
    if (!currentText) return;
    const pages = currentSources.map((source) => source.pageNumber).filter((page): page is number => page !== null);
    chunks.push({
      chunkIndex: chunks.length,
      content: currentText,
      tokenEstimate: Math.ceil(currentText.length / 4),
      pageStart: pages.length ? Math.min(...pages) : null,
      pageEnd: pages.length ? Math.max(...pages) : null,
      metadata: { sources: currentSources },
    });
    currentText = "";
    currentSources = [];
  };

  for (const segment of segments) {
    const segmentText = segment.content;
    const segmentStart = documentOffset;
    documentOffset += segmentText.length + 1;
    if (!segmentText.trim()) continue;

    if (segmentText.length > chunkSize) {
      flush();
      let cursor = 0;
      while (cursor < segmentText.length) {
        let end = Math.min(cursor + chunkSize, segmentText.length);
        if (end < segmentText.length) {
          const newline = segmentText.lastIndexOf("\n", end);
          if (newline > cursor + Math.floor(chunkSize / 2)) end = newline;
        }
        const content = segmentText.slice(cursor, end);
        chunks.push({
          chunkIndex: chunks.length,
          content,
          tokenEstimate: Math.ceil(content.length / 4),
          pageStart: segment.pageNumber,
          pageEnd: segment.pageNumber,
          metadata: { sources: [{
            startOffset: segmentStart + cursor,
            endOffset: segmentStart + end,
            pageNumber: segment.pageNumber,
            sourceMetadata: segment.sourceMetadata,
          }] },
        });
        if (end >= segmentText.length) break;
        cursor = Math.max(cursor + 1, end - safeOverlap);
      }
      continue;
    }

    const separator = currentText ? "\n\n" : "";
    if (currentText.length + separator.length + segmentText.length > chunkSize) flush();
    const chunkSeparator = currentText ? "\n\n" : "";
    const relativeStart = currentText.length + chunkSeparator.length;
    currentText += chunkSeparator + segmentText;
    currentSources.push({
      startOffset: segmentStart,
      endOffset: segmentStart + segmentText.length,
      pageNumber: segment.pageNumber,
      sourceMetadata: { ...segment.sourceMetadata, chunkTextStart: relativeStart },
    });
  }
  flush();
  return chunks;
}
