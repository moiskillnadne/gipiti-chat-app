// Small hostile files, and the real worker that parses them.

import { deflateSync } from "node:zlib";
import { Document, Packer, Paragraph } from "docx";
import { describe, expect, it } from "vitest";

import { parseInWorker } from "@/server/modules/document-parser/parse-in-worker";
import { zipOf } from "./zip-of";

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

type ParseOptions = {
  maxChars?: number;
  /** Aborts the parse after this long. */
  abortAfterMs?: number;
  signal?: AbortSignal;
  priority?: "turn" | "background";
  timeoutMs?: number;
};

const parse = (
  kind: "pdf" | "docx" | "docx-html",
  bytes: Uint8Array,
  {
    maxChars = 1000,
    abortAfterMs = 20_000,
    signal = AbortSignal.timeout(abortAfterMs),
    priority = "background",
    timeoutMs,
  }: ParseOptions = {}
): Promise<string> =>
  parseInWorker({ kind, bytes, maxChars, priority, signal, timeoutMs });

/** Seconds of work for the parser in a few dozen kilobytes. */
const slowPdf = (): Uint8Array =>
  pdfWithContent(Buffer.alloc(40 * MEGABYTE, "q Q\n"));

const smallDocx = (): Promise<Buffer> =>
  Packer.toBuffer(
    new Document({ sections: [{ children: [new Paragraph("Готово")] }] })
  );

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

// Real workers: slow on a busy machine.
describe("parseInWorker", { timeout: 30_000 }, () => {
  it("kills a PDF that takes too long, without holding up the process", async () => {
    // Arrange: 40 MB of drawing operators. Nothing to read, so no text limit
    // would ever stop it.
    const bytes = slowPdf();

    // Act
    const blocked = await longestBlockMs(async () => {
      await expect(
        parse("pdf", bytes, { abortAfterMs: 700 })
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

      for (const kind of ["docx", "docx-html"] as const) {
        await expect(parse(kind, bytes)).rejects.toMatchObject({
          reason: "ZipRefusedError",
        });
      }
    }
  );

  it("says when a document ends at the heap limit of the parser", async () => {
    // Arrange: under the zip caps, but too dense. About 0.8 GB for 3 s.
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${"<w:p/>".repeat(2 * MEGABYTE)}</w:body></w:document>`;
    const bytes = zipOf([["word/document.xml", xml]]);

    // Act and assert
    await expect(
      parse("docx-html", bytes, { timeoutMs: 60_000, abortAfterMs: 60_000 })
    ).rejects.toMatchObject({ reason: "heap" });
  }, 70_000);

  it("ends a parse that runs longer than its time", async () => {
    await expect(
      parse("pdf", slowPdf(), { timeoutMs: 300 })
    ).rejects.toMatchObject({ reason: "timeout" });
  });

  it("runs a waiting turn before a background parse that came earlier", async () => {
    // Arrange
    const bytes = await smallDocx();
    const finished: string[] = [];
    const run = async (
      name: string,
      priority: "turn" | "background"
    ): Promise<void> => {
      await parse("docx-html", bytes, { priority });
      finished.push(name);
    };

    // Act: the first one takes the free parser, the others wait.
    await Promise.all([
      run("running", "background"),
      run("background", "background"),
      run("turn", "turn"),
    ]);

    // Assert
    expect(finished).toEqual(["running", "turn", "background"]);
  });

  it("drops an aborted waiting parse at once and goes on with the queue", async () => {
    // Arrange
    const bytes = await smallDocx();
    const controller = new AbortController();
    const finished: string[] = [];
    const running = parse("pdf", slowPdf(), { timeoutMs: 1000 }).catch(() => {
      finished.push("running");
    });
    const waiting = parse("docx", bytes, { signal: controller.signal });
    const next = parse("docx", bytes);

    // Act
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ reason: "aborted" });
    finished.push("waiting");
    await running;

    // Assert
    expect(finished).toEqual(["waiting", "running"]);
    await expect(next).resolves.toContain("Готово");
  });

  it("rejects an already aborted parse", async () => {
    await expect(
      parse("docx", await smallDocx(), { signal: AbortSignal.abort() })
    ).rejects.toMatchObject({ reason: "aborted" });
  });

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
