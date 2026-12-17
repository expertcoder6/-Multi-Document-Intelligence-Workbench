import { readFile } from "node:fs/promises";
import path from "node:path";
import { FileRejectedError } from "../errors/app-error";

const allowedTypes = {
  ".pdf": { mimeTypes: ["application/pdf"] as readonly string[], mimeType: "application/pdf" },
  ".txt": { mimeTypes: ["text/plain"] as readonly string[], mimeType: "text/plain" },
  ".csv": {
    mimeTypes: ["text/csv", "application/csv", "application/vnd.ms-excel"] as readonly string[],
    mimeType: "text/csv",
  },
} as const;

export interface ValidatedUpload {
  readonly displayName: string;
  readonly extension: ".pdf" | ".txt" | ".csv";
  readonly mimeType: string;
  readonly pageCount: number | null;
}

export async function validateUploadedFile(file: Express.Multer.File): Promise<ValidatedUpload> {
  const displayName = getDisplayName(file.originalname);
  const extension = path.extname(displayName).toLowerCase();
  if (!isAllowedExtension(extension)) {
    throw new FileRejectedError("UNSUPPORTED_EXTENSION", "Supported file extensions are PDF, TXT, and CSV");
  }

  const expected = allowedTypes[extension];
  if (!expected.mimeTypes.includes(file.mimetype.toLowerCase())) {
    throw new FileRejectedError("INVALID_MIME_TYPE", "The declared MIME type does not match the file extension");
  }

  const buffer = await readFile(file.path);
  if (buffer.length === 0) {
    throw new FileRejectedError("EMPTY_FILE", "The uploaded file is empty");
  }

  if (extension === ".pdf") {
    if (!hasPdfStructure(buffer)) {
      throw new FileRejectedError("MALFORMED_PDF", "The PDF signature or end-of-file structure is invalid");
    }
    return { displayName, extension, mimeType: expected.mimeType, pageCount: null };
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (text.includes("\u0000") || /[\u0001-\u0008\u000B\u000C\u000E-\u001F]/u.test(text)) {
      throw new Error("Binary control character in text file");
    }
    if (extension === ".csv" && !hasValidCsvQuoting(text)) {
      throw new FileRejectedError("MALFORMED_CSV", "The CSV contains an invalid or unclosed quoted field");
    }
  } catch (error: unknown) {
    if (error instanceof FileRejectedError) throw error;
    throw new FileRejectedError("MALFORMED_TEXT", "The text document is not valid UTF-8 text");
  }

  return { displayName, extension, mimeType: expected.mimeType, pageCount: null };
}

function hasValidCsvQuoting(text: string): boolean {
  let inQuotedField = false;
  let afterQuotedField = false;
  let atFieldStart = true;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotedField) {
      if (character === '"') {
        if (text[index + 1] === '"') index += 1;
        else {
          inQuotedField = false;
          afterQuotedField = true;
        }
      }
      continue;
    }

    if (afterQuotedField) {
      if (character === ",") {
        afterQuotedField = false;
        atFieldStart = true;
      } else if (character === "\n" || character === "\r") {
        afterQuotedField = false;
        atFieldStart = true;
        if (character === "\r" && text[index + 1] === "\n") index += 1;
      } else {
        return false;
      }
      continue;
    }

    if (character === '"') {
      if (!atFieldStart) return false;
      inQuotedField = true;
      atFieldStart = false;
    } else if (character === ",") {
      atFieldStart = true;
    } else if (character === "\n" || character === "\r") {
      atFieldStart = true;
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      atFieldStart = false;
    }
  }

  return !inQuotedField;
}

function hasPdfStructure(buffer: Buffer): boolean {
  const header = buffer.subarray(0, Math.min(buffer.length, 1024)).toString("latin1");
  if (!header.includes("%PDF-")) return false;

  const tail = buffer.subarray(Math.max(0, buffer.length - 2048)).toString("latin1");
  const trailerMatch = /startxref\s+(\d+)\s+%%EOF[\s\u0000]*$/su.exec(tail);
  if (!trailerMatch?.[1]) return false;
  const crossReferenceOffset = Number(trailerMatch[1]);
  if (!Number.isSafeInteger(crossReferenceOffset) || crossReferenceOffset < 0 || crossReferenceOffset >= buffer.length) {
    return false;
  }
  const xrefTarget = buffer.subarray(crossReferenceOffset, crossReferenceOffset + 32).toString("latin1").trimStart();
  return xrefTarget.startsWith("xref") || /^\d+\s+\d+\s+obj\b/u.test(xrefTarget);
}

function isAllowedExtension(extension: string): extension is keyof typeof allowedTypes {
  return Object.hasOwn(allowedTypes, extension);
}

function getDisplayName(originalName: string): string {
  const displayName = path.basename(originalName.replace(/\\/gu, "/")).trim();
  return displayName.slice(0, 255) || "unnamed-document";
}
