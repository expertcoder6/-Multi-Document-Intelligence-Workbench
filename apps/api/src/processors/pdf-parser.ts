import { createRequire } from "node:module";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";

interface PdfJsModule {
  getDocument(parameters: {
    readonly data: Uint8Array;
    readonly isEvalSupported: false;
    readonly useSystemFonts: true;
  }): { readonly promise: Promise<PDFDocumentProxy> };
}

const requireFromApi = createRequire(__filename);
const pdfjs = requireFromApi("pdfjs-dist/legacy/build/pdf.mjs") as PdfJsModule;

export interface ParsedPdfPage {
  readonly pageNumber: number;
  readonly text: string;
}

export interface ParsedPdf {
  readonly pageCount: number;
  readonly pages: readonly ParsedPdfPage[];
}

/** Extract every page independently. The worker and evaluation modes remain disabled for server processing. */
export async function parsePdfPages(buffer: Buffer): Promise<ParsedPdf> {
  const loadingTask = pdfjs.getDocument({
    data: Uint8Array.from(buffer),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  let document: PDFDocumentProxy | undefined;
  try {
    document = await loadingTask.promise;
    const pages: ParsedPdfPage[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent({ includeMarkedContent: false });
      let text = "";
      let previousY: number | undefined;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const y = item.transform[5];
        if (text && ((y !== undefined && previousY !== undefined && y !== previousY) || item.hasEOL)) text += "\n";
        text += item.str;
        previousY = y;
      }
      pages.push({ pageNumber, text });
      page.cleanup();
    }
    return { pageCount: document.numPages, pages };
  } finally {
    if (document) await document.destroy();
    else await loadingTask.promise.catch(() => undefined);
  }
}
