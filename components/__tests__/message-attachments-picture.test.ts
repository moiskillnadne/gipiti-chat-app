import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MessageAttachments } from "@/components/message-attachments";

const IMG_TAG = /<img[^>]*>/;

describe("MessageAttachments picture", () => {
  // Metrika sends the address of a loaded picture that has a `srcset`.
  it("draws the optimised picture with no srcset and no file name", () => {
    const markup = renderToStaticMarkup(
      createElement(MessageAttachments, {
        parts: [
          {
            type: "file",
            mediaType: "image/png",
            filename: "secret.png",
            url: "https://store.public.blob.vercel-storage.com/a.png",
          },
        ],
      })
    );

    const image = IMG_TAG.exec(markup)?.[0] ?? "";

    expect(image).toContain('src="/_next/image?url=');
    expect(image.toLowerCase()).not.toContain("srcset");
    expect(image).not.toContain("secret");
  });
});
