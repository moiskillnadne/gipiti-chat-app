/**
 * An in-process stand-in for the Blob store's HTTP API, for the integration
 * tests of uploads.
 *
 * `@vercel/blob` sends its requests with undici's own `fetch`, which
 * `vi.spyOn(globalThis, "fetch")` cannot see. So the SDK is pointed at this
 * server through `VERCEL_BLOB_API_URL`, and only the reads of public blob
 * URLs (plain `fetch` in `fetchAttachmentBytes`) are stubbed on
 * `globalThis.fetch`, by `respondToPublicRead`.
 *
 * It also plays the store's side of a client token: a `PUT` is checked against
 * the signed pathname, type, size and lifetime, and a pathname can be written
 * once.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export const TEST_STORE_ID = "teststore";
export const TEST_BLOB_TOKEN = `vercel_blob_rw_${TEST_STORE_ID}_integrationsecret`;
export const PUBLIC_BLOB_HOST = `https://${TEST_STORE_ID}.public.blob.vercel-storage.com`;

type StoredFakeBlob = { body: Buffer; contentType: string; uploadedAt: Date };

type ClientTokenPayload = {
  pathname: string;
  allowedContentTypes?: string[];
  maximumSizeInBytes?: number;
  validUntil: number;
};

export type FakeBlobStore = {
  apiUrl: string;
  /** Every pathname written, in order, by the server or by a client. */
  writes: string[];
  /** Every URL deleted, in order. */
  deletedUrls: string[];
  has: (pathname: string) => boolean;
  pathnames: () => string[];
  read: (pathname: string) => Buffer | undefined;
  /** Puts a blob in the store as if somebody had uploaded it. */
  seed: (pathname: string, body: Buffer, contentType: string) => void;
  /** Empties the store and forgets every write, deletion and planned failure. */
  clear: () => void;
  /** How many API requests have arrived and not been answered yet. */
  inFlightRequests: () => number;
  /** Makes every call to the API answer after this many milliseconds. */
  setDelayMs: (milliseconds: number) => void;
  /** Makes the next call to the API fail with a 503 `times` times. */
  failNextCalls: (times: number) => void;
  /** What `fetch(publicUrl)` answers, or null for a URL of another host. */
  respondToPublicRead: (url: string) => Response | null;
  close: () => Promise<void>;
};

const publicUrlOf = (pathname: string): string =>
  `${PUBLIC_BLOB_HOST}/${pathname}`;

const pathnameOfPublicUrl = (url: string): string =>
  decodeURIComponent(new URL(url).pathname.slice(1));

const readBody = async (request: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks);
};

/** `vercel_blob_client_<storeId>_<base64(signature.base64(payload))>`. */
const readClientTokenPayload = (authorization: string): ClientTokenPayload => {
  const token = authorization.replace("Bearer ", "");
  const decoded = Buffer.from(
    token.split("_").slice(4).join("_"),
    "base64"
  ).toString("utf8");
  const payload = decoded.slice(decoded.indexOf(".") + 1);

  return JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
};

const isClientToken = (authorization: string): boolean =>
  authorization.startsWith("Bearer vercel_blob_client_");

export const startFakeBlobStore = async (): Promise<FakeBlobStore> => {
  const blobs = new Map<string, StoredFakeBlob>();
  const writes: string[] = [];
  const deletedUrls: string[] = [];
  let remainingFailures = 0;
  let delayMs = 0;
  let inFlight = 0;

  const describeBlob = (pathname: string, blob: StoredFakeBlob) => ({
    url: publicUrlOf(pathname),
    downloadUrl: `${publicUrlOf(pathname)}?download=1`,
    pathname,
    size: blob.body.byteLength,
    contentType: blob.contentType,
    contentDisposition: "inline",
    cacheControl: "public, max-age=31536000",
    uploadedAt: blob.uploadedAt.toISOString(),
  });

  const server: Server = createServer(async (request, response) => {
    const send = (status: number, payload: unknown): void => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    const fail = (status: number, code: string, message: string): void =>
      send(status, { error: { code, message } });

    inFlight += 1;
    response.on("close", () => {
      inFlight -= 1;
    });
    const url = new URL(request.url ?? "/", "http://fake.test");
    const body = await readBody(request);
    const authorization = String(request.headers.authorization ?? "");
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    if (remainingFailures > 0) {
      remainingFailures -= 1;
      fail(503, "service_unavailable", "Down for the test");
      return;
    }

    if (request.method === "GET" && url.searchParams.has("url")) {
      const pathname = pathnameOfPublicUrl(url.searchParams.get("url") ?? "");
      const found = blobs.get(pathname);
      if (found) {
        send(200, describeBlob(pathname, found));
      } else {
        fail(404, "not_found", "This blob does not exist.");
      }
      return;
    }

    if (request.method === "GET") {
      const prefix = url.searchParams.get("prefix") ?? "";
      const limit = Number(url.searchParams.get("limit") ?? "1000");
      const matching = [...blobs.entries()]
        .filter(([pathname]) => pathname.startsWith(prefix))
        .slice(0, limit)
        .map(([pathname, blob]) => describeBlob(pathname, blob));
      send(200, { blobs: matching, hasMore: false });
      return;
    }

    if (request.method === "POST" && url.pathname === "/delete") {
      const { urls } = JSON.parse(body.toString("utf8")) as { urls: string[] };
      for (const deletedUrl of urls) {
        deletedUrls.push(deletedUrl);
        blobs.delete(pathnameOfPublicUrl(deletedUrl));
      }
      send(200, {});
      return;
    }

    if (request.method === "PUT") {
      const pathname = decodeURIComponent(url.pathname.slice(1));
      const contentType = String(request.headers["x-content-type"] ?? "");

      if (isClientToken(authorization)) {
        const signed = readClientTokenPayload(authorization);
        const isOutsideToken =
          signed.pathname !== pathname ||
          !(signed.allowedContentTypes ?? [contentType]).includes(
            contentType
          ) ||
          body.byteLength >
            (signed.maximumSizeInBytes ?? Number.POSITIVE_INFINITY);
        if (signed.validUntil < Date.now()) {
          fail(403, "forbidden", "Token expired");
          return;
        }
        if (isOutsideToken) {
          fail(403, "forbidden", "The request does not match the token");
          return;
        }
      }
      if (blobs.has(pathname)) {
        fail(400, "bad_request", "This blob already exists");
        return;
      }

      const stored = { body, contentType, uploadedAt: new Date() };
      blobs.set(pathname, stored);
      writes.push(pathname);
      send(200, describeBlob(pathname, stored));
      return;
    }

    fail(404, "not_found", "Unknown route");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    apiUrl: `http://127.0.0.1:${port}`,
    writes,
    deletedUrls,
    has: (pathname) => blobs.has(pathname),
    pathnames: () => [...blobs.keys()],
    read: (pathname) => blobs.get(pathname)?.body,
    seed: (pathname, body, contentType) => {
      blobs.set(pathname, { body, contentType, uploadedAt: new Date() });
      writes.push(pathname);
    },
    clear: () => {
      blobs.clear();
      writes.length = 0;
      deletedUrls.length = 0;
      remainingFailures = 0;
      delayMs = 0;
    },
    inFlightRequests: () => inFlight,
    setDelayMs: (milliseconds) => {
      delayMs = milliseconds;
    },
    failNextCalls: (times) => {
      remainingFailures = times;
    },
    respondToPublicRead: (url) => {
      if (!url.startsWith(PUBLIC_BLOB_HOST)) {
        return null;
      }
      const found = blobs.get(pathnameOfPublicUrl(url));

      return found
        ? new Response(new Uint8Array(found.body), {
            status: 200,
            headers: { "content-length": String(found.body.byteLength) },
          })
        : new Response("not found", { status: 404 });
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
};
