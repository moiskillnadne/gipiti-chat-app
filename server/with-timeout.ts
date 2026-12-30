export class TimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`No answer in ${timeoutMs} ms`);
    this.name = "TimeoutError";
  }
}

/** `promise`, or a rejection once `timeoutMs` has passed. */
export const withTimeout = async <Value>(
  promise: Promise<Value>,
  timeoutMs: number
): Promise<Value> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(timeoutMs)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};
