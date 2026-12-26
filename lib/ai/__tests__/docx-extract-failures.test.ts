// What is remembered about a failed parse, and how a turn uses the parser.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import {
  DocumentParseError,
  parseInWorker,
} from "@/server/modules/document-parser/parse-in-worker";
import { attachDocxContentForModel } from "../docx-extract";
import { DOCX_MIME_TYPE } from "../docx-mime-type";
import { resetDocxTextCache } from "../docx-text-cache";

vi.mock("server-only", () => ({}));
vi.mock(
  "@/server/modules/document-parser/parse-in-worker",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/server/modules/document-parser/parse-in-worker")
    >()),
    parseInWorker: vi.fn(),
  })
);

const DEADLINE_MS = 30_000;
const TEN_MINUTES_MS = 10 * 60 * 1000;
const UNREADABLE_TEXT = '[Не удалось прочитать файл "report.docx".]';

const docxMessage = (name = "report"): ChatMessage => ({
  id: name,
  role: "user",
  parts: [
    {
      type: "file",
      mediaType: DOCX_MIME_TYPE,
      filename: "report.docx",
      url: `https://store.public.blob.vercel-storage.com/${name}.docx`,
    },
  ],
});

const readText = async (): Promise<string | undefined> => {
  const [message] = await attachDocxContentForModel([docxMessage()]);
  const [part] = message.parts;
  return part.type === "text" ? part.text : undefined;
};

/** Never answers: only the signal ends it, as in the real parser. */
const hang = ({ signal }: { signal: AbortSignal }): Promise<string> =>
  new Promise((_resolve, reject) => {
    const abort = (): void => reject(new DocumentParseError("aborted"));
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
  });

describe("attachDocxContentForModel after a failed parse", () => {
  beforeEach(() => {
    resetDocxTextCache();
    vi.mocked(parseInWorker).mockReset().mockResolvedValue("<p>ok</p>");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bytes"))
    );
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(["aborted", "memory", "exit", "worker", "ParserLoadError"])(
    "does not remember a parse that failed with %s",
    async (reason) => {
      // Arrange
      vi.mocked(parseInWorker).mockRejectedValueOnce(
        new DocumentParseError(reason)
      );

      // Act
      const first = await readText();
      const second = await readText();

      // Assert
      expect(first).toBe(UNREADABLE_TEXT);
      expect(second).toContain("<p>ok</p>");
    }
  );

  it.each(["timeout", "heap", "ZipRefusedError"])(
    "remembers a parse that failed with %s for 10 minutes",
    async (reason) => {
      // Arrange
      const start = Date.now();
      const now = vi.spyOn(Date, "now").mockReturnValue(start);
      vi.mocked(parseInWorker).mockRejectedValueOnce(
        new DocumentParseError(reason)
      );
      await readText();

      // Act
      now.mockReturnValue(start + TEN_MINUTES_MS - 1);
      const before = await readText();
      now.mockReturnValue(start + TEN_MINUTES_MS);
      const after = await readText();

      // Assert
      expect(before).toBe(UNREADABLE_TEXT);
      expect(after).toContain("<p>ok</p>");
      expect(parseInWorker).toHaveBeenCalledTimes(2);
    }
  );

  it("ends a turn at its deadline and does not remember it", async () => {
    // Arrange: fake timers do not drive `AbortSignal.timeout`.
    const deadline = new AbortController();
    const createTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) =>
        ms === DEADLINE_MS ? deadline.signal : createTimeout(ms)
      );
    vi.mocked(parseInWorker).mockImplementationOnce(hang);

    // Act
    const pending = readText();
    await vi.waitFor(() => expect(parseInWorker).toHaveBeenCalled());
    deadline.abort();
    const first = await pending;
    timeout.mockRestore();
    const second = await readText();

    // Assert
    expect(first).toBe(UNREADABLE_TEXT);
    expect(second).toContain("<p>ok</p>");
  });

  it("parses the documents of a turn one at a time, past a failure", async () => {
    // Arrange
    let running = 0;
    let mostRunning = 0;
    let calls = 0;
    vi.mocked(parseInWorker).mockImplementation(async () => {
      calls += 1;
      const call = calls;
      running += 1;
      mostRunning = Math.max(mostRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      if (call === 2) {
        throw new DocumentParseError("worker");
      }
      return "<p>ok</p>";
    });

    // Act
    const results = await attachDocxContentForModel(
      ["one", "two", "three"].map(docxMessage)
    );

    // Assert
    expect(mostRunning).toBe(1);
    expect(calls).toBe(3);
    expect(
      results.filter(
        ({ parts }) =>
          parts[0].type === "text" && parts[0].text === UNREADABLE_TEXT
      )
    ).toHaveLength(1);
  });
});
