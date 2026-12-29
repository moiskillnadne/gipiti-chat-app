import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Page, Response, TestInfo } from "@playwright/test";

import { attachJson, expect, stripQuery, test } from "./host-log";
import { readRuSmokeEnv } from "./ru-smoke-env";
import {
  openNewChat,
  SMOKE_STORAGE_STATE_PATH,
  skipWithoutAccount,
} from "./smoke-account";

const env = readRuSmokeEnv(process.env);

const BIG_PNG_PATH = resolve(
  __dirname,
  "../../public/images/blog/referat/image1-big.png"
);
const LARGE_PNG_BYTES = Math.round(9.5 * 1024 * 1024);
const UPLOAD_COMPLETE_PATH = /\/api\/v1\/uploads\/[^/]+\/complete$/;
const BLOB_API_HOST = "blob.vercel-storage.com";
// Behind our nginx proxy the server hands out this front instead of the store.
const UPLOAD_FRONT_PATH_PREFIX = "/_blob-upload/";
const UPLOAD_DEADLINE_MS = 4 * 60 * 1000;
// Measured, not asserted: MegaFon read 3 MB from the public Blob host in 41 s.
const READ_BACK_TIMEOUT_MS = 3 * 60 * 1000;
// Upload, read-back and the preview decode, plus the page itself.
const TEST_TIMEOUT_MS = UPLOAD_DEADLINE_MS + 2 * READ_BACK_TIMEOUT_MS + 60_000;
const POLL_INTERVAL_MS = 250;

type UploadKind = "text" | "png" | "large-png";

type UploadCase = {
  title: string;
  fileName: string;
  mediaType: string;
  kind: UploadKind;
  isImage: boolean;
};

type CompleteBody = {
  url: string;
  sizeBytes: number;
  status: string;
};

const UPLOAD_CASES: UploadCase[] = [
  {
    title: "small text file (~4 KB)",
    fileName: "ru-smoke-small.txt",
    mediaType: "text/plain",
    kind: "text",
    isImage: false,
  },
  {
    title: "3 MB PNG",
    fileName: "ru-smoke-3mb.png",
    mediaType: "image/png",
    kind: "png",
    isImage: true,
  },
  {
    title: "9.5 MB PNG",
    fileName: "ru-smoke-9-5mb.png",
    mediaType: "image/png",
    kind: "large-png",
    isImage: true,
  },
];

test.use({ storageState: SMOKE_STORAGE_STATE_PATH });

/** Built inside the test, so listing the tests reads no file. */
const buildFile = (kind: UploadKind): Buffer => {
  if (kind === "text") {
    const line = "Проверка загрузки файла из России через мобильную сеть. ";
    return Buffer.from(line.repeat(70), "utf-8");
  }
  const png = readFileSync(BIG_PNG_PATH);
  if (kind === "png") {
    return png;
  }
  // The same PNG with random bytes after IEND: still a valid image.
  return Buffer.concat([png, randomBytes(LARGE_PNG_BYTES - png.length)]);
};

type PutTarget = "store" | "front";

/**
 * Which road an upload PUT took: straight to the store, or through the upload
 * front on our own host (nginx in Russia forwards it to the store). Null for
 * any other response.
 */
const readPutTarget = (
  response: Response,
  siteHost: string
): PutTarget | null => {
  if (response.request().method() !== "PUT") {
    return null;
  }
  const { host, pathname } = new URL(response.url());
  if (host === BLOB_API_HOST) {
    return "store";
  }
  if (host === siteHost && pathname.startsWith(UPLOAD_FRONT_PATH_PREFIX)) {
    return "front";
  }
  return null;
};

const isCompleteRequest = (response: Response): boolean =>
  response.request().method() === "POST" &&
  UPLOAD_COMPLETE_PATH.test(new URL(response.url()).pathname);

/**
 * Waits until the file shows as attached (in the preview row, no longer
 * uploading). A failed upload empties the row and raises an error toast, so
 * the toast is checked on every tick and fails the test with its text.
 */
const waitForAttached = async (
  page: Page,
  { fileName, isImage }: { fileName: string; isImage: boolean }
): Promise<void> => {
  const preview = page.getByTestId("attachments-preview");
  // A picture's tile shows no name; a document's tile shows it as text.
  const attached = isImage
    ? preview.locator("img")
    : preview.getByText(fileName, { exact: true });
  const errorToast = page.locator('[data-sonner-toast][data-type="error"]');
  const deadline = Date.now() + UPLOAD_DEADLINE_MS;

  while (Date.now() < deadline) {
    if ((await errorToast.count()) > 0) {
      const text = (await errorToast.first().textContent()) ?? "";
      throw new Error(`Upload failed, error toast: ${text.trim()}`);
    }
    const isUploading =
      (await page.getByTestId("attachment-uploading").count()) > 0;
    const isAttached = (await attached.count()) > 0;
    if (isAttached && !isUploading) {
      return;
    }
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
  throw new Error(
    `Upload of ${fileName} did not finish in ${UPLOAD_DEADLINE_MS} ms`
  );
};

type BlobReadBack = {
  target: string;
  elapsedMs: number;
  status?: number;
  receivedBytes?: number;
  kilobitsPerSecond?: number;
  error?: string;
};

const warn = (testInfo: TestInfo, description: string): void => {
  testInfo.annotations.push({ type: "warning", description });
};

/** Reads the uploaded file from its public URL and measures the speed. */
const readBlobBack = async (page: Page, url: string): Promise<BlobReadBack> => {
  const startedAt = Date.now();
  const target = stripQuery(url);
  try {
    const response = await page.request.get(url, {
      timeout: READ_BACK_TIMEOUT_MS,
    });
    const body = await response.body();
    const elapsedMs = Date.now() - startedAt;
    return {
      target,
      elapsedMs,
      status: response.status(),
      receivedBytes: body.length,
      kilobitsPerSecond: Math.round((body.length * 8) / Math.max(elapsedMs, 1)),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      target,
      elapsedMs: Date.now() - startedAt,
      error: message.split("\n")[0],
    };
  }
};

/** `<site>/_blob-read/<pathname><search>` for a stored store URL. */
const buildFrontReadUrl = (storedUrl: string): string => {
  const { pathname, search } = new URL(storedUrl);
  return `${env.baseUrl}/_blob-read${pathname}${search}`;
};

/**
 * How long the composer's preview image took to decode (it loads from the
 * public Blob host too), or null when it did not within the timeout.
 */
const measurePreviewDecode = async (page: Page): Promise<number | null> => {
  const startedAt = Date.now();
  const previewImage = page
    .getByTestId("attachments-preview")
    .locator("img")
    .first();
  try {
    await expect
      .poll(
        () =>
          previewImage.evaluate(
            (image) => (image as HTMLImageElement).naturalWidth
          ),
        { timeout: READ_BACK_TIMEOUT_MS }
      )
      .toBeGreaterThan(0);
    return Date.now() - startedAt;
  } catch {
    return null;
  }
};

test.describe("media upload (PUT via front or store, read direct and via front)", () => {
  for (const uploadCase of UPLOAD_CASES) {
    test(uploadCase.title, async ({ page }, testInfo) => {
      test.setTimeout(TEST_TIMEOUT_MS);
      skipWithoutAccount(env);
      const file = buildFile(uploadCase.kind);

      const measurements: Record<string, unknown> = {
        file: uploadCase.fileName,
        uploadedBytes: file.length,
      };
      const siteHost = new URL(env.baseUrl).host;
      const blobPuts: { target: PutTarget; status: number }[] = [];
      const completeStatuses: number[] = [];
      page.on("response", (response) => {
        const target = readPutTarget(response, siteHost);
        if (target) {
          blobPuts.push({ target, status: response.status() });
        }
        if (isCompleteRequest(response)) {
          completeStatuses.push(response.status());
        }
      });
      // `complete` may be retried by the client; wait for the answer that won.
      const completePromise = page
        .waitForResponse(
          (response) =>
            isCompleteRequest(response) && response.status() === 200,
          { timeout: UPLOAD_DEADLINE_MS }
        )
        .catch(() => null);

      try {
        await openNewChat(page);
        const startedAt = Date.now();
        await page.locator('input[type="file"]').first().setInputFiles({
          name: uploadCase.fileName,
          mimeType: uploadCase.mediaType,
          buffer: file,
        });
        await waitForAttached(page, uploadCase);
        measurements.attachedAfterMs = Date.now() - startedAt;

        const completeResponse = await completePromise;
        expect(completeResponse, "no 200 from uploads complete").toBeDefined();
        const completed = (await completeResponse?.json()) as CompleteBody;
        measurements.reportedBytes = completed.sizeBytes;

        expect(blobPuts.length, "no upload PUT was seen").toBeGreaterThan(0);
        // An upload may succeed on a repeat: only the last PUT must.
        expect(blobPuts.at(-1)?.status).toBeLessThan(300);

        // The read-back measures the public Blob host; only a wrong answer
        // fails the test, a slow or broken link is recorded with a warning.
        const readBack = await readBlobBack(page, completed.url);
        measurements.blobReadBack = readBack;
        if (readBack.error) {
          warn(testInfo, `Blob read-back did not finish: ${readBack.error}`);
        } else {
          expect(readBack.status).toBeLessThan(300);
          expect(readBack.receivedBytes).toBe(completed.sizeBytes);
        }
        // The same file through our nginx front, read after the direct one
        // (a warm cache may flatter it). Before the `/_blob-read/` location is
        // deployed the app answers 404 there; the test cannot tell that from
        // the store's own 404, so a 404 only warns until
        // RU_SMOKE_READ_FRONT_LIVE=1 says the front is live.
        const frontReadBack = await readBlobBack(
          page,
          buildFrontReadUrl(completed.url)
        );
        measurements.frontReadBack = frontReadBack;
        if (frontReadBack.error) {
          warn(
            testInfo,
            `Front read-back did not finish: ${frontReadBack.error}`
          );
        } else if (frontReadBack.status === 404 && !env.isReadFrontLive) {
          warn(testInfo, "Front read-back answered 404: is nginx rolled out?");
        } else {
          expect(frontReadBack.status).toBeLessThan(300);
          expect(frontReadBack.receivedBytes).toBe(completed.sizeBytes);
        }
        if (uploadCase.isImage) {
          measurements.previewDecodedAfterMs = await measurePreviewDecode(page);
          if (measurements.previewDecodedAfterMs === null) {
            warn(testInfo, "The attachment preview did not decode in time");
          }
        }
      } finally {
        measurements.blobPuts = blobPuts;
        measurements.blobPutCount = blobPuts.length;
        measurements.completeStatuses = completeStatuses;
        await attachJson(testInfo, "upload.json", measurements);
      }
    });
  }
});
