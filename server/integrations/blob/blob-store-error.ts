/** The Blob store could not be reached or refused a call; the cause is kept. */
export class BlobStoreError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "BlobStoreError";
  }
}
