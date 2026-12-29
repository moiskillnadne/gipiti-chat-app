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

  it("saves under the given name with an anchor that never enters the page", async () => {
    const saved: string[] = [];
    const appendChild = vi.fn();
    const link = {
      href: "",
      download: "",
      click: () => saved.push(link.download),
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("content")));
    vi.stubGlobal("document", {
      createElement: () => link,
      body: { appendChild, append: appendChild },
    });

    await downloadFromUrl("https://gipiti.ru/x", "x", "report.pdf");

    expect(saved).toEqual(["report.pdf"]);
    expect(appendChild).not.toHaveBeenCalled();
  });
});
