// Parses one PDF or .docx off the main thread. pdf.js and mammoth are
// synchronous for as long as a file makes them, so only a thread that can be
// killed keeps a hostile file from holding up the chats. Plain JavaScript: a
// worker runs it as it is.

import { parentPort, workerData } from "node:worker_threads";

import { assertDocxWithinLimits } from "./zip-guard.mjs";

/** Stops reading, also inside a page, once the text is longer than kept. */
const readPdf = async (pdfBytes, maxChars) => {
  const { getDocumentProxy } = await import("unpdf");
  const document = await getDocumentProxy(pdfBytes);
  const pages = [];
  let length = 0;

  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const reader = page.streamTextContent().getReader();
    let pageText = "";
    while (length + pageText.length <= maxChars) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      for (const item of value.items) {
        if ("str" in item) {
          pageText += `${item.str}${item.hasEOL ? "\n" : ""}`;
        }
      }
    }
    pageText = pageText.trim();
    pages.push(pageText);
    length += pageText.length;
    if (length > maxChars) {
      // The thread ends with the answer: nothing else to clean up.
      break;
    }
  }

  return pages.filter(Boolean).join("\n\n");
};

const readDocx = async (docxBytes) => {
  const buffer = Buffer.from(docxBytes);
  assertDocxWithinLimits(buffer);
  const { default: mammoth } = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
};

try {
  const text =
    workerData.kind === "pdf"
      ? await readPdf(workerData.bytes, workerData.maxChars)
      : await readDocx(workerData.bytes);
  // One more than is kept tells the caller that the text was cut.
  parentPort.postMessage({ text: text.slice(0, workerData.maxChars + 2) });
} catch (error) {
  // The name only: a parser's message can quote the file.
  parentPort.postMessage({
    errorName: error instanceof Error ? error.name : "Error",
  });
}
