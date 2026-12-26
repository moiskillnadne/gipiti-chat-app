import { describe, expect, it } from "vitest";

import { resolveLatestTemplateUrl } from "@/lib/ai/resolve-latest-template";
import {
  POTX_MIME_TYPE,
  PPTX_MIME_TYPE,
} from "@/lib/attachments/presentation-types";
import type { ChatMessage } from "@/lib/types";

const message = (id: string, ...files: [string, string][]): ChatMessage => ({
  id,
  role: "user",
  parts: files.map(([mediaType, url]) => ({ type: "file", mediaType, url })),
});

describe("resolveLatestTemplateUrl", () => {
  it("takes the presentation attached last", () => {
    const messages = [
      message("1", [PPTX_MIME_TYPE, "first"]),
      message("2", [POTX_MIME_TYPE, "second"], [PPTX_MIME_TYPE, "third"]),
      message("3", ["application/pdf", "report"]),
    ];

    expect(resolveLatestTemplateUrl(messages)).toBe("third");
  });

  it("finds none without a presentation", () => {
    expect(
      resolveLatestTemplateUrl([message("1", ["application/pdf", "a"])])
    ).toBeUndefined();
  });
});
