import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signClientUpload } from "../client-upload";

const TOKEN = "vercel_blob_rw_TestStore_secretpart";
const PATHNAME = "u/user/upload/file.pdf";
const NOW = new Date("2026-03-04T05:06:07.000Z");
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const BEARER_CLIENT_TOKEN_PATTERN = /^Bearer vercel_blob_client_/;

type ClientTokenPayload = {
  pathname: string;
  addRandomSuffix: boolean;
  allowedContentTypes: string[];
  maximumSizeInBytes: number;
  validUntil: number;
};

/** `vercel_blob_client_<storeId>_<base64(signature.base64(payload))>`. */
const readPayload = (clientToken: string): ClientTokenPayload => {
  const encoded = clientToken.split("_").slice(4).join("_");
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  const payload = decoded.slice(decoded.indexOf(".") + 1);

  return JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
};

beforeEach(() => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", TOKEN);
  vi.stubEnv("VERCEL_BLOB_API_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("signClientUpload", () => {
  it("signs the pathname, the one type, the size cap and 15 minutes", async () => {
    // Arrange
    const validUntil = new Date(NOW.getTime() + FIFTEEN_MINUTES_MS);

    // Act
    const request = await signClientUpload({
      pathname: PATHNAME,
      mediaType: "application/pdf",
      maxSizeBytes: 1000,
      validUntil,
    });
    const payload = readPayload(
      request.headers.authorization.replace("Bearer ", "")
    );

    // Assert
    expect(payload).toMatchObject({
      pathname: PATHNAME,
      addRandomSuffix: false,
      allowedContentTypes: ["application/pdf"],
      maximumSizeInBytes: 1000,
      validUntil: NOW.getTime() + FIFTEEN_MINUTES_MS,
    });
  });

  it("returns the request to make, with the protocol headers", async () => {
    // Act
    const request = await signClientUpload({
      pathname: PATHNAME,
      mediaType: "text/csv",
      maxSizeBytes: 5,
      validUntil: NOW,
    });

    // Assert
    expect(request).toEqual({
      method: "PUT",
      url: `https://blob.vercel-storage.com/${PATHNAME}`,
      headers: {
        authorization: expect.stringMatching(BEARER_CLIENT_TOKEN_PATTERN),
        "x-api-version": "7",
        "x-content-type": "text/csv",
      },
    });
  });

  it("changes only the url, and adds the store's as fallback, when a base URL is given", async () => {
    // Arrange
    const input = {
      pathname: PATHNAME,
      mediaType: "text/csv",
      maxSizeBytes: 5,
      validUntil: NOW,
    };

    // Act
    const direct = await signClientUpload(input);
    const viaFront = await signClientUpload({
      ...input,
      baseUrl: "https://front.example.test/_blob-upload",
    });

    // Assert
    expect(viaFront.url).toBe(
      `https://front.example.test/_blob-upload/${PATHNAME}`
    );
    expect(viaFront.method).toBe(direct.method);
    expect(viaFront.headers).toEqual(direct.headers);
    expect(viaFront.fallbackUrl).toBe(direct.url);
    expect(direct).not.toHaveProperty("fallbackUrl");
  });

  it("fails without a read-write token", async () => {
    // Arrange
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");

    // Act
    const signing = signClientUpload({
      pathname: PATHNAME,
      mediaType: "text/csv",
      maxSizeBytes: 5,
      validUntil: NOW,
    });

    // Assert
    await expect(signing).rejects.toThrow("BLOB_READ_WRITE_TOKEN");
  });
});
