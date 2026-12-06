/**
 * An HTTP error response that carried no usable error body: a platform 413 or
 * 504 page, an HTML or plain-text body, or JSON without an error `code`.
 */
export class HttpResponseError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "HttpResponseError";
    this.status = status;
  }
}
