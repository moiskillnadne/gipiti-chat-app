import { describe, expect, it } from "vitest";

import { type BlobReadFront, toBlobReadUrl } from "@/lib/blob/blob-read-url";

const STORE_HOST = "abc123.public.blob.vercel-storage.com";
const FRONT: BlobReadFront = {
  storeHost: STORE_HOST,
  frontUrl: "https://gipiti.ru/_blob-read",
};

describe("toBlobReadUrl", () => {
  it("rewrites a URL of the store, keeping path, query and hash", () => {
    const url = `https://${STORE_HOST}/u/1/2/a%20b.png?download=1#x`;

    const result = toBlobReadUrl(url, FRONT);

    expect(result).toBe(
      "https://gipiti.ru/_blob-read/u/1/2/a%20b.png?download=1#x"
    );
  });

  it.each([
    [
      "another blob store",
      "https://other.public.blob.vercel-storage.com/a.png",
    ],
    ["another host", "https://example.com/a.png"],
    ["http on the store host", `http://${STORE_HOST}/a.png`],
    ["a relative path", "/images/a.png"],
    ["a data URL", "data:image/png;base64,AAAA"],
    ["a blob URL", "blob:https://gipiti.ru/1234"],
    ["garbage", "not a url"],
  ])("leaves %s unchanged", (_label, url) => {
    expect(toBlobReadUrl(url, FRONT)).toBe(url);
  });

  it("leaves a store URL unchanged without a front", () => {
    const url = `https://${STORE_HOST}/a.png`;

    expect(toBlobReadUrl(url, null)).toBe(url);
  });
});
