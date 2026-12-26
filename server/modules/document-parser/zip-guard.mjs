// An Office document (.docx, .pptx) is a zip: this inflates it under a hard cap
// on the real output, not on the sizes the zip declares, before anything parses
// it. Plain JavaScript, because the parser worker loads it as it is.

import { inflateRawSync } from "node:zlib";

const END_SIGNATURE = 0x06_05_4b_50;
const ENTRY_SIGNATURE = 0x02_01_4b_50;
const LOCAL_SIGNATURE = 0x04_03_4b_50;
const END_LENGTH = 22;
const MAX_COMMENT_LENGTH = 0xff_ff;
const ZIP64_MARK = 0xff_ff_ff_ff;
const STORED = 0;
const DEFLATED = 8;
const XML_ENTRY = /\.(xml|rels)$/i;

/**
 * Measured on an M-series laptop, mammoth 1.13 (`extractRawText`), XML of
 * minimal paragraphs, the densest there is:
 * - in the main thread: 2 MB blocked 0.4 s (0.4 GB of memory), 8 MB 1.8 s
 *   (1.3 GB), 16 MB 4.2 s (2.5 GB), 22 MB 6 s (2.9 GB), 65 MB died;
 * - in the worker (nothing blocks): 6 MB read in 1.9 s (+0.75 GB); 8 to 12 MB
 *   of this density end at the worker's heap limit after 3 to 4 s; 16 MB and up
 *   are refused here in 0.1 s;
 * - a document of 600 pages written by the `docx` library is read in 0.3 s
 *   (+0.12 GB). Word's own markup is larger but much less dense.
 * So 16 MB passes honest documents, and the heap limit ends a denser one.
 */
export const MAX_DOCX_XML_BYTES = 16 * 1024 * 1024;
/** Everything inflated, pictures included: the file itself is at most 25 MB. */
export const MAX_DOCX_INFLATED_BYTES = 64 * 1024 * 1024;
/** A Word document has tens of parts, one with many pictures a few hundred. */
export const MAX_DOCX_ENTRIES = 2000;

const DOCX_LIMITS = {
  xmlBytes: MAX_DOCX_XML_BYTES,
  inflatedBytes: MAX_DOCX_INFLATED_BYTES,
  entries: MAX_DOCX_ENTRIES,
};

/**
 * A presentation has several parts per slide and may hold large uncompressed
 * pictures. Its XML is parsed part by part (see `pptx/xml.mjs`), never whole.
 */
const PRESENTATION_LIMITS = {
  xmlBytes: 32 * 1024 * 1024,
  inflatedBytes: 128 * 1024 * 1024,
  entries: 5000,
};

export class ZipRefusedError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "ZipRefusedError";
  }
}

const findEnd = (buffer) => {
  const lowest = Math.max(0, buffer.length - END_LENGTH - MAX_COMMENT_LENGTH);
  for (let at = buffer.length - END_LENGTH; at >= lowest; at -= 1) {
    if (buffer.readUInt32LE(at) === END_SIGNATURE) {
      return at;
    }
  }
  throw new ZipRefusedError("not a zip");
};

/** The inflated bytes of one entry, refusing one longer than `limit`. */
const inflateEntry = (buffer, entry, limit) => {
  const method = buffer.readUInt16LE(entry + 10);
  const size = buffer.readUInt32LE(entry + 20);
  const local = buffer.readUInt32LE(entry + 42);
  if (size === ZIP64_MARK || local === ZIP64_MARK) {
    throw new ZipRefusedError("zip64");
  }
  if (buffer.readUInt32LE(local) !== LOCAL_SIGNATURE) {
    throw new ZipRefusedError("broken entry");
  }
  const start =
    local +
    30 +
    buffer.readUInt16LE(local + 26) +
    buffer.readUInt16LE(local + 28);
  const data = buffer.subarray(start, start + size);
  if (method === STORED) {
    if (data.length > limit) {
      throw new ZipRefusedError("too large");
    }
    return data;
  }
  if (method !== DEFLATED) {
    throw new ZipRefusedError("unknown compression");
  }
  try {
    // zlib stops as soon as the output passes the limit.
    return inflateRawSync(data, { maxOutputLength: Math.max(1, limit) });
  } catch {
    throw new ZipRefusedError("too large or broken");
  }
};

/**
 * Inflates every entry under the limits and hands each to `onEntry`. Throws
 * `ZipRefusedError` for a zip that is broken or inflates too far.
 */
const walkZip = (buffer, limits, onEntry) => {
  const end = findEnd(buffer);
  let entry = buffer.readUInt32LE(end + 16);
  let entries = 0;
  let totalBytes = 0;
  let xmlBytes = 0;

  // By signature, not by the declared count: that is how the reader walks it.
  while (buffer.readUInt32LE(entry) === ENTRY_SIGNATURE) {
    entries += 1;
    if (entries > limits.entries) {
      throw new ZipRefusedError("too many entries");
    }
    const nameLength = buffer.readUInt16LE(entry + 28);
    const name = buffer.toString("utf8", entry + 46, entry + 46 + nameLength);
    const isXml = XML_ENTRY.test(name);
    const limit = Math.min(
      limits.inflatedBytes - totalBytes,
      isXml ? limits.xmlBytes - xmlBytes : limits.inflatedBytes
    );
    const data = inflateEntry(buffer, entry, limit);
    totalBytes += data.length;
    xmlBytes += isXml ? data.length : 0;
    onEntry?.(name, data, buffer.readUInt32LE(entry + 20));
    entry +=
      46 +
      nameLength +
      buffer.readUInt16LE(entry + 30) +
      buffer.readUInt16LE(entry + 32);
  }
  if (entries === 0) {
    throw new ZipRefusedError("empty zip");
  }
};

/** Throws `ZipRefusedError` for a zip that is broken or inflates too far. */
export const assertDocxWithinLimits = (buffer) => {
  walkZip(buffer, DOCX_LIMITS);
};

/**
 * The files of a .pptx by name. What is read is exactly what was checked: no
 * second zip reader, which could see other entries than the guard did.
 */
export const readPresentationZip = (buffer) => {
  const files = new Map();
  let packedBytes = 0;
  walkZip(buffer, PRESENTATION_LIMITS, (name, data, size) => {
    // Honest entries lie one after another. Thousands of entries over one
    // stream inflate to next to nothing and take minutes to.
    packedBytes += size;
    if (packedBytes > buffer.length) {
      throw new ZipRefusedError("overlapping entries");
    }
    if (name.endsWith("/")) {
      return;
    }
    // Part names are compared without case.
    const key = name.toLowerCase();
    if (files.has(key)) {
      throw new ZipRefusedError("duplicate entry");
    }
    files.set(key, { name, data });
  });
  return files;
};
