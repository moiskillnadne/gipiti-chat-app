/** Rejects when `work` has not settled within `limitMs`; the work itself goes on. */
export const withTimeLimit = async <Result>(
  work: PromiseLike<Result>,
  limitMs: number
): Promise<Result> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Time limit")), limitMs);
  });

  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
};
