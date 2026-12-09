import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BlobReadProvider, useBlobReadUrl } from "@/contexts/blob-read-context";

const STORE_URL = "https://abc123.public.blob.vercel-storage.com/u/1/a.png";

const Probe = () => createElement("span", null, useBlobReadUrl()(STORE_URL));

describe("useBlobReadUrl", () => {
  it("is the identity without a provider", () => {
    const markup = renderToStaticMarkup(createElement(Probe));

    expect(markup).toBe(`<span>${STORE_URL}</span>`);
  });

  it("rewrites a store URL under a provider with a front", () => {
    const front = {
      storeHost: "abc123.public.blob.vercel-storage.com",
      frontUrl: "https://gipiti.ru/_blob-read",
    };

    const markup = renderToStaticMarkup(
      createElement(BlobReadProvider, {
        front,
        // biome-ignore lint/correctness/noChildrenProp: the provider's props type requires children
        children: createElement(Probe),
      })
    );

    expect(markup).toBe("<span>https://gipiti.ru/_blob-read/u/1/a.png</span>");
  });
});
