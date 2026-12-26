import { Worker } from "node:worker_threads";

/** The JavaScript heap of a parser; past it the thread dies, not the process. */
const MAX_WORKER_HEAP_MB = 768;
/**
 * Decompressed streams live outside the heap, so the growth of the process is
 * watched too.
 */
const MAX_MEMORY_GROWTH_BYTES = 1024 * 1024 * 1024;
const MEMORY_CHECK_MS = 50;
/**
 * The longest one parse runs, the wait for a parser not counted: an honest file
 * takes a few seconds, and the files queued behind need time too.
 */
const PARSE_TIMEOUT_MS = 20_000;

export class DocumentParseError extends Error {
  /** Why: the parser's error name, `aborted`, `timeout`, `memory` or `exit`. */
  readonly reason: string;

  constructor(reason: string) {
    super(`The document was not parsed: ${reason}`);
    this.name = "DocumentParseError";
    this.reason = reason;
  }
}

type WorkerAnswer = { text: string } | { errorName: string };

type ParseInput = {
  kind: "pdf" | "docx";
  bytes: Uint8Array;
  maxChars: number;
  /** Kills the parser. */
  signal: AbortSignal;
};

const runParser = ({
  kind,
  bytes,
  maxChars,
  signal,
}: ParseInput): Promise<string> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DocumentParseError("aborted"));
      return;
    }
    const startRss = process.memoryUsage.rss();
    // The URL form is what lets the bundler ship the worker and its imports.
    const worker = new Worker(new URL("./parser-worker.mjs", import.meta.url), {
      workerData: { kind, bytes, maxChars },
      resourceLimits: { maxOldGenerationSizeMb: MAX_WORKER_HEAP_MB },
    });

    let isSettled = false;
    const finish = (settle: () => void): void => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      clearInterval(watch);
      clearTimeout(timeout);
      signal.removeEventListener("abort", onAbort);
      worker.terminate().catch(() => {
        // Already gone.
      });
      settle();
    };
    const fail = (reason: string): void =>
      finish(() => reject(new DocumentParseError(reason)));
    const onAbort = (): void => fail("aborted");
    const watch = setInterval(() => {
      if (process.memoryUsage.rss() - startRss > MAX_MEMORY_GROWTH_BYTES) {
        fail("memory");
      }
    }, MEMORY_CHECK_MS);

    const timeout = setTimeout(() => fail("timeout"), PARSE_TIMEOUT_MS);
    signal.addEventListener("abort", onAbort, { once: true });
    worker.once("message", (answer: WorkerAnswer) => {
      if ("text" in answer) {
        finish(() => resolve(answer.text));
      } else {
        fail(answer.errorName);
      }
    });
    worker.once("error", (error) => fail(error.name));
    worker.once("exit", () => fail("exit"));
  });

/** One parser at a time on an instance: each may take much memory. */
let queue: Promise<unknown> = Promise.resolve();

/** The text of a PDF or .docx. Rejects with `DocumentParseError`. */
export const parseInWorker = (input: ParseInput): Promise<string> => {
  const parsed = queue.then(() => runParser(input));
  queue = parsed.catch(() => {
    // The caller of this parse gets the failure; the next one runs.
  });
  return parsed;
};
