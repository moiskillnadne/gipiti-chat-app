export type LimitedBody =
  | { kind: "read"; body: Uint8Array<ArrayBuffer> }
  | { kind: "too_large" }
  /** The sender did not finish in time. */
  | { kind: "too_slow" };

/**
 * The request's bytes as they came, given up as soon as they pass `maxBytes`
 * or `timeoutMs`: a declared length is not believed, and an undeclared one is
 * not buffered.
 */
export const readLimitedBody = async (
  request: Request,
  { maxBytes, timeoutMs }: { maxBytes: number; timeoutMs: number }
): Promise<LimitedBody> => {
  if (Number(request.headers.get("content-length")) > maxBytes) {
    return { kind: "too_large" };
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let isTimedOut = false;
  // A cancel ends the read that is waiting.
  const deadline = setTimeout(() => {
    isTimedOut = true;
    reader?.cancel();
  }, timeoutMs);

  try {
    while (reader) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return { kind: "too_large" };
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(deadline);
  }

  return isTimedOut
    ? { kind: "too_slow" }
    : { kind: "read", body: new Uint8Array(Buffer.concat(chunks)) };
};
