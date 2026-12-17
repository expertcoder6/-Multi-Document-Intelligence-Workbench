import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const directory = path.resolve("scripts/fixtures/synthetic");
async function main(): Promise<void> {
  await mkdir(directory, { recursive: true });
  const encodedPdf = await readFile(path.resolve("scripts/fixtures/synthetic/pages.pdf.base64"), "utf8");
  await Promise.all([
    writeFile(path.join(directory, "pages.pdf"), Buffer.from(encodedPdf.trim(), "base64")),
    writeFile(path.join(directory, "notes.txt"), "Synthetic TXT line one\r\nSynthetic TXT line two\r\n"),
    writeFile(path.join(directory, "records.csv"), "Name,Department,Status\nAda,Research,Active\nLin,Operations,Pending\n"),
  ]);
  process.stdout.write(`Created synthetic PDF, TXT, and CSV samples in ${directory}\n`);
}

void main();
