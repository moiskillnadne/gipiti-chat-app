import { pathToRegexp } from "next/dist/compiled/path-to-regexp";
import { describe, expect, it } from "vitest";

import {
  blobFrontRewrites,
  toBlobStoreHost,
} from "@/lib/blob/blob-front-routing";

const TOKEN = "vercel_blob_rw_TestStore_secretpart";
const UPLOAD_PREFIX = "/api/v1/blob-front/upload";
const FRONT_CONDITION = [{ type: "header", key: "x-gipiti-front", value: "1" }];

const isUploadPath = (path: string): boolean =>
  pathToRegexp(blobFrontRewrites(TOKEN)[0].source).test(path);

describe("toBlobStoreHost", () => {
  it("lower-cases the store id of the token", () => {
    // Act
    const host = toBlobStoreHost(TOKEN);

    // Assert
    expect(host).toBe("teststore.public.blob.vercel-storage.com");
  });

  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["of another kind", "vercel_blob_client_abc_def"],
    ["without a store id", "vercel_blob_rw_"],
  ])("is undefined for a token that is %s", (_case, token) => {
    // Act
    const host = toBlobStoreHost(token);

    // Assert
    expect(host).toBeUndefined();
  });
});

describe("blobFrontRewrites", () => {
  it("forwards uploads to the Blob API and reads to the store, behind the header", () => {
    // Act
    const rewrites = blobFrontRewrites(TOKEN);

    // Assert
    expect(rewrites).toEqual([
      {
        source:
          "/api/v1/blob-front/upload/u/:userId([A-Za-z0-9-]+)/:uploadId([A-Za-z0-9-]+)/:fileName([A-Za-z0-9._-]+)",
        has: FRONT_CONDITION,
        destination:
          "https://blob.vercel-storage.com/u/:userId/:uploadId/:fileName",
      },
      {
        source: "/api/v1/blob-front/read/:path+",
        has: FRONT_CONDITION,
        destination: "https://teststore.public.blob.vercel-storage.com/:path+",
      },
    ]);
  });

  it.each([undefined, "not-a-token"])(
    "has no read rule with the token %j",
    (token) => {
      // Act
      const rewrites = blobFrontRewrites(token);

      // Assert
      expect(rewrites).toHaveLength(1);
      expect(rewrites[0].source).toContain("/upload/");
    }
  );

  it("never puts the token into a rule", () => {
    // Act
    const serialized = JSON.stringify(blobFrontRewrites(TOKEN));

    // Assert
    expect(serialized).not.toContain("secretpart");
  });

  it("takes the pathname the app signs", () => {
    // Act
    const isTaken = isUploadPath(
      `${UPLOAD_PREFIX}/u/6f1b6a0e-0c4e/0a5f6f4a-9c11/photo_1.v2.jpg`
    );

    // Assert
    expect(isTaken).toBe(true);
  });

  it.each([
    ["without the u/ folder", "/user/upload/photo.jpg"],
    ["with too few segments", "/u/user/photo.jpg"],
    ["with too many segments", "/u/user/upload/normalized/photo.jpg"],
    ["with a dot in an id", "/u/us.er/upload/photo.jpg"],
    ["with an encoded name", "/u/user/upload/my%20photo.jpg"],
  ])("refuses a pathname %s", (_case, path) => {
    // Act
    const isTaken = isUploadPath(`${UPLOAD_PREFIX}${path}`);

    // Assert
    expect(isTaken).toBe(false);
  });
});
