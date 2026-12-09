import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";

const isFromTrustedProxyMock = vi.hoisted(() => vi.fn());

vi.mock("@/server/http/client-ip", () => ({
  isFromTrustedProxy: isFromTrustedProxyMock,
}));

const TOKEN = "vercel_blob_rw_AbC123_secret";

describe("getBlobReadFront", () => {
  beforeEach(() => {
    isFromTrustedProxyMock.mockReturnValue(true);
    vi.stubEnv("BLOB_READ_FRONT_URL", "https://gipiti.ru/_blob-read/");
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", TOKEN);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("returns the store host and the front when every condition holds", () => {
    const front = getBlobReadFront(new Headers());

    expect(front).toEqual({
      storeHost: "abc123.public.blob.vercel-storage.com",
      frontUrl: "https://gipiti.ru/_blob-read",
    });
  });

  it("is null for a request that did not come through the proxy", () => {
    isFromTrustedProxyMock.mockReturnValue(false);

    expect(getBlobReadFront(new Headers())).toBeNull();
  });

  it("is null without the variable", () => {
    vi.stubEnv("BLOB_READ_FRONT_URL", "");

    expect(getBlobReadFront(new Headers())).toBeNull();
  });

  it("is null without the store token", () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");

    expect(getBlobReadFront(new Headers())).toBeNull();
  });
});
