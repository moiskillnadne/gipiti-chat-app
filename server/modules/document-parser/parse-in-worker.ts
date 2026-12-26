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
  /**
   * Why: the parser's error name (`ParserLoadError` when its library did not
   * load), `aborted`, `timeout`, `heap` (the thread's heap limit), `memory`
   * (the growth of the process), `worker` (the script did not load or the
   * thread crashed) or `exit`.
   */
  readonly reason: string;

  constructor(reason: string) {
    super(`The document was not parsed: ${reason}`);
    this.name = "DocumentParseError";
    this.reason = reason;
  }
}

type WorkerAnswer = { output: unknown } | { errorName: string };

/** A chat turn waits for its answer, so it goes ahead of background work. */
type ParsePriority = "turn" | "background";

type JobControl = {
  priority: ParsePriority;
  /** Takes a waiting parse out of the queue, or kills the running parser. */
  signal: AbortSignal;
  /** Override of `PARSE_TIMEOUT_MS`. */
  timeoutMs?: number;
};

type ParseInput = JobControl & {
  /** `docx` gives plain text, `docx-html` keeps the structure as HTML. */
  kind: "pdf" | "docx" | "docx-html" | "pptx-text";
  bytes: Uint8Array;
  maxChars: number;
};

/** What the thread is started with, and how it is run. */
type WorkerInput = JobControl &
  (
    | ParseInput
    | { kind: "pptx-template"; bytes: Uint8Array }
    | { kind: "pptx-assemble"; job: unknown }
  );

const runParser = ({
  priority: _priority,
  signal,
  timeoutMs = PARSE_TIMEOUT_MS,
  ...workerData
}: WorkerInput): Promise<unknown> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DocumentParseError("aborted"));
      return;
    }
    const startRss = process.memoryUsage.rss();
    // The URL form is what lets the bundler ship the worker and its imports.
    const worker = new Worker(new URL("./parser-worker.mjs", import.meta.url), {
      workerData,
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

    const timeout = setTimeout(() => fail("timeout"), timeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
    worker.once("message", (answer: WorkerAnswer) => {
      if ("output" in answer) {
        finish(() => resolve(answer.output));
      } else {
        fail(answer.errorName);
      }
    });
    worker.once("error", (error: Error & { code?: string }) =>
      fail(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "heap" : "worker")
    );
    worker.once("exit", () => fail("exit"));
  });

type ParseJob = {
  input: WorkerInput;
  resolve: (output: unknown) => void;
  reject: (error: unknown) => void;
  /** Takes the waiting job out of the queue. */
  leave: () => void;
};

const waitingJobs: Record<ParsePriority, ParseJob[]> = {
  turn: [],
  background: [],
};

/** One parser at a time on an instance: each may take much memory. */
let isParserBusy = false;

const startNextJob = (): void => {
  if (isParserBusy) {
    return;
  }
  const job = waitingJobs.turn.shift() ?? waitingJobs.background.shift();
  if (!job) {
    return;
  }
  isParserBusy = true;
  job.input.signal.removeEventListener("abort", job.leave);
  runParser(job.input)
    .then(job.resolve, job.reject)
    .finally(() => {
      isParserBusy = false;
      startNextJob();
    });
};

/**
 * One job of the worker, whose answer the caller knows the shape of. Waiting
 * turns run before waiting background jobs, each in the order they came.
 * Rejects with `DocumentParseError`.
 */
export const runInWorker = (input: WorkerInput): Promise<unknown> =>
  new Promise((resolve, reject) => {
    if (input.signal.aborted) {
      reject(new DocumentParseError("aborted"));
      return;
    }
    const jobs = waitingJobs[input.priority];
    const job: ParseJob = {
      input,
      resolve,
      reject,
      leave: () => {
        jobs.splice(jobs.indexOf(job), 1);
        reject(new DocumentParseError("aborted"));
      },
    };
    input.signal.addEventListener("abort", job.leave, { once: true });
    jobs.push(job);
    startNextJob();
  });

/** The text of a PDF, .docx or presentation: see `runInWorker`. */
export const parseInWorker = async (input: ParseInput): Promise<string> =>
  (await runInWorker(input)) as string;
