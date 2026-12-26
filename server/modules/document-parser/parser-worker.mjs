// Parses one PDF, .docx or presentation off the main thread, and builds a
// presentation on an uploaded template. pdf.js and mammoth are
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

/** The presentation modules load jszip and the XML parser only when used. */
const readPptxText = async (pptxBytes, maxChars) => {
  const { readPresentationText } = await loadLibrary(
    () => import("./pptx/text.mjs")
  );
  return readPresentationText(pptxBytes, maxChars);
};

const describePptxTemplate = async (pptxBytes) => {
  const { describeTemplate } = await loadLibrary(
    () => import("./pptx/describe.mjs")
  );
  return describeTemplate(pptxBytes);
};

const assemblePptx = async (_bytes, _maxChars, job) => {
  const { assemblePresentation } = await loadLibrary(
    () => import("./pptx/assemble.mjs")
  );
  return await assemblePresentation(job);
};

const READERS = {
  pdf: readPdf,
  docx: readDocx,
  "docx-html": readDocxHtml,
  "pptx-text": readPptxText,
  "pptx-template": describePptxTemplate,
  "pptx-assemble": assemblePptx,
};

try {
  const read = READERS[workerData.kind];
  const output = await read(
    workerData.bytes,
    workerData.maxChars,
    workerData.job
  );
  // One more than is kept tells the caller that the text was cut.
  parentPort.postMessage({
    output:
      typeof output === "string"
        ? output.slice(0, workerData.maxChars + 2)
        : output,
  });
} catch (error) {
  // The name only: a parser's message can quote the file.
  parentPort.postMessage({
    errorName: error instanceof Error ? error.name : "Error",
  });
}
