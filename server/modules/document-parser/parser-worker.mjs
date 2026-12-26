// Parses one PDF or .docx off the main thread. pdf.js and mammoth are
// synchronous for as long as a file makes them, so only a thread that can be
// killed keeps a hostile file from holding up the chats. Plain JavaScript: a
// worker runs it as it is.

import { parentPort, workerData } from "node:worker_threads";

import { assertDocxWithinLimits } from "./zip-guard.mjs";

/**
 * A library that did not load says nothing about the file, so it gets a name of
 * its own.
 */
const loadLibrary = async (load) => {
  try {
    return await load();
  } catch {
    const error = new Error("The parser library did not load");
    error.name = "ParserLoadError";
    throw error;
  }
};

/** Stops reading, also inside a page, once the text is longer than kept. */
const readPdf = async (pdfBytes, maxChars) => {
  const { getDocumentProxy } = await loadLibrary(() => import("unpdf"));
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
  const { default: mammoth } = await loadLibrary(() => import("mammoth"));
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
};

/**
 * The structure as HTML: headings, lists, tables, bold and italic. Images are
 * replaced here, before the cut, so that their tags take no room in the text.
 */
const readDocxHtml = async (docxBytes) => {
  const buffer = Buffer.from(docxBytes);
  assertDocxWithinLimits(buffer);
  const { default: mammoth } = await loadLibrary(() => import("mammoth"));
  // Returning an empty src keeps mammoth from inlining images as base64.
  const dropImages = mammoth.images.imgElement(() =>
    Promise.resolve({ src: "" })
  );
  const result = await mammoth.convertToHtml(
    { buffer },
    { convertImage: dropImages }
  );
  return result.value.replace(/<img[^>]*>/gi, "[изображение]");
};

const READERS = { pdf: readPdf, docx: readDocx, "docx-html": readDocxHtml };

try {
  const read = READERS[workerData.kind];
  const text = await read(workerData.bytes, workerData.maxChars);
  // One more than is kept tells the caller that the text was cut.
  parentPort.postMessage({ text: text.slice(0, workerData.maxChars + 2) });
} catch (error) {
  // The name only: a parser's message can quote the file.
  parentPort.postMessage({
    errorName: error instanceof Error ? error.name : "Error",
  });
}
