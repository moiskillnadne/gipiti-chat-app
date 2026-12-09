import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadFromUrl } from "@/lib/download";

describe("downloadFromUrl", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws when the answer is not ok, so an error page is never saved", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const download = downloadFromUrl("https://gipiti.ru/x.png", "x.png");

    await expect(download).rejects.toThrow("status 404");
  });
});
