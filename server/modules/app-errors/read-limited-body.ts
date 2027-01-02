/**
 * The request's bytes as they came, or null as soon as they pass `maxBytes`:
 * a declared length is not believed, and an undeclared one is not buffered.
 */
export const readLimitedBody = async (
  request: Request,
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer> | null> => {
  if (Number(request.headers.get("content-length")) > maxBytes) {
    return null;
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  return new Uint8Array(Buffer.concat(chunks));
};
