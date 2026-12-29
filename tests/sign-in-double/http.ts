import type { IncomingMessage, ServerResponse } from "node:http";

const MAX_BODY_BYTES = 16_384;
const FORM_TYPE = "application/x-www-form-urlencoded";

/** The form of a POST. `null` when it is not a form or is too large. */
export const readForm = async (
  request: IncomingMessage
): Promise<URLSearchParams | null> => {
  if (!request.headers["content-type"]?.startsWith(FORM_TYPE)) {
    return null;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(chunk);
  }

  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
};

export const sendJson = (
  response: ServerResponse,
  status: number,
  body: Record<string, unknown>
): void => {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
};

export const sendHtml = (
  response: ServerResponse,
  status: number,
  html: string
): void => {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(html);
};

export const sendRedirect = (
  response: ServerResponse,
  location: string,
  headers: Record<string, string> = {}
): void => {
  response.writeHead(302, {
    Location: location,
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end();
};
