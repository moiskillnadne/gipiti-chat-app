// Small hostile files, and the real worker that parses them.

import { deflateRawSync, deflateSync } from "node:zlib";
import { Document, Packer, Paragraph } from "docx";
import { describe, expect, it } from "vitest";

import { parseInWorker } from "@/server/modules/projects/file-text/parse-in-worker";

const MEGABYTE = 1024 * 1024;

/** A one-page PDF whose content stream is `content`, deflated. */
const pdfWithContent = (content: Buffer): Uint8Array => {
  const data = deflateSync(content);
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"
    ),
    Buffer.concat([
      Buffer.from(
        `<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`
      ),
      data,
      Buffer.from("\nendstream"),
    ]),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  ];
  const parts = [Buffer.from("%PDF-1.7\n")];
  const offsets: number[] = [];
  let offset = parts[0].length;
  for (const [index, body] of objects.entries()) {
    const object = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      body,
      Buffer.from("\nendobj\n"),
    ]);
    offsets.push(offset);
    parts.push(object);
    offset += object.length;
  }
  const table = offsets
    .map((at) => `${String(at).padStart(10, "0")} 00000 n \n`)
    .join("");
  parts.push(
    Buffer.from(
      `xref\n0 6\n0000000000 65535 f \n${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`
    )
  );
  return Buffer.concat(parts);
};

/** A zip of deflated entries, without checksums: nothing here checks them. */
const zipOf = (entries: [string, string][]): Uint8Array => {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02_01_4b_50, 0);
    header.writeUInt16LE(8, 10);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    files.push(local, Buffer.from(name), data);
    directory.push(header, Buffer.from(name));
    offset += local.length + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
};

const parse = (
  kind: "pdf" | "docx",
  bytes: Uint8Array,
  { maxChars = 1000, timeoutMs = 20_000 } = {}
): Promise<string> =>
  parseInWorker({
    kind,
    bytes,
    maxChars,
    signal: AbortSignal.timeout(timeoutMs),
  });

/** The longest the event loop did not turn while `work` ran. */
const longestBlockMs = async (work: () => Promise<void>): Promise<number> => {
  let longest = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  }, 10);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return longest;
};

describe("parseInWorker", () => {
  it("kills a PDF that takes too long, without holding up the process", async () => {
    // Arrange: 40 MB of drawing operators in a few dozen kilobytes. Nothing to
    // read, so no text limit would ever stop it; seconds of work.
    const bytes = pdfWithContent(Buffer.alloc(40 * MEGABYTE, "q Q\n"));

    // Act
    const blocked = await longestBlockMs(async () => {
      await expect(
        parse("pdf", bytes, { timeoutMs: 700 })
      ).rejects.toMatchObject({ reason: "aborted" });
    });

    // Assert
    expect(bytes.byteLength).toBeLessThan(200_000);
    expect(blocked).toBeLessThan(500);
  });

  it("stops inside a page once the text is long enough", async () => {
    const bytes = pdfWithContent(
      Buffer.alloc(
        4 * MEGABYTE,
        "BT /F1 12 Tf 10 700 Td (aaaaaaaaaaaaaaaaaaaa) Tj ET\n"
      )
    );

    const text = await parse("pdf", bytes);

    expect(text).toHaveLength(1002);
  });

  it.each([
    [
      "XML that inflates past the limit",
      [["word/document.xml", "<w:p/>".repeat(3 * MEGABYTE)]],
    ],
    [
      "too many entries",
      Array.from({ length: 2001 }, (_, index) => [`word/${index}.xml`, "x"]),
    ],
  ] as [string, [string, string][]][])(
    "refuses a .docx with %s",
    async (_name, entries) => {
      const bytes = zipOf(entries);

      await expect(parse("docx", bytes)).rejects.toMatchObject({
        reason: "ZipRefusedError",
      });
    }
  );

  it("parses the next file after a failure", async () => {
    const good = await Packer.toBuffer(
      new Document({ sections: [{ children: [new Paragraph("Готово")] }] })
    );

    const [bad, next] = await Promise.allSettled([
      parse("docx", new TextEncoder().encode("not a zip")),
      parse("docx", good),
    ]);

    expect(bad.status).toBe("rejected");
    expect(next).toMatchObject({
      value: expect.stringContaining("Готово"),
    });
  });
});
