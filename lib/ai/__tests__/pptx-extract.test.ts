// What the model reads in place of an attached presentation.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchBytesMock } = vi.hoisted(() => ({ fetchBytesMock: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/uploads/attachment-fetch-policy", () => ({
  fetchAttachmentBytes: fetchBytesMock,
}));

import { attachOfficeContentForModel } from "@/lib/ai/office-extract";
import { pptxTextCache } from "@/lib/ai/pptx-extract";
import { PPTX_MIME_TYPE } from "@/lib/attachments/presentation-types";
import type { ChatMessage } from "@/lib/types";
import { readTemplate } from "@/server/modules/document-parser/__tests__/pptx-files";

const MESSAGE: ChatMessage = {
  id: "1",
  role: "user",
  parts: [
    {
      type: "file",
      mediaType: PPTX_MIME_TYPE,
      filename: "brand.pptx",
      url: "https://store.public.blob.vercel-storage.com/brand.pptx",
    },
  ],
};

const readText = async (canUseTemplate = true): Promise<string> => {
  const [message] = await attachOfficeContentForModel([MESSAGE], {
    canUseTemplate,
  });
  const [part] = message.parts;
  return part.type === "text" ? part.text : "";
};

describe("attachOfficeContentForModel", { timeout: 30_000 }, () => {
  beforeEach(() => {
    pptxTextCache.clear();
    fetchBytesMock.mockReset();
    fetchBytesMock.mockResolvedValue(readTemplate("corporate-4x3.pptx"));
    vi.spyOn(console, "error").mockImplementation(() => {
      // The unreadable case logs.
    });
  });

  it("gives the slides, the notes and how to use the template", async () => {
    const text = await readText();

    expect(text).toContain('Содержимое презентации "brand.pptx":');
    expect(text).toContain("Заголовок: Old secret slide 1");
    expect(text).toContain("Заметки докладчика: Old secret note");
    expect(text).toContain("useTemplate: true");
  });

  it("does not name the tool to a model without tools", async () => {
    expect(await readText(false)).not.toContain("useTemplate");
  });

  it("is byte-stable, from the cache and after it", async () => {
    const first = await readText();
    const cached = await readText();
    pptxTextCache.clear();

    expect(cached).toBe(first);
    expect(await readText()).toBe(first);
    expect(fetchBytesMock).toHaveBeenCalledTimes(2);
  });

  it("leaves a note for a file that cannot be read", async () => {
    fetchBytesMock.mockResolvedValue(new TextEncoder().encode("not a zip"));

    expect(await readText()).toBe('[Не удалось прочитать файл "brand.pptx".]');
  });
});
