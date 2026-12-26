import { beforeEach, describe, expect, it, vi } from "vitest";

import { DOCX_MIME_TYPE } from "@/lib/ai/docx-mime-type";
import { attachOfficeContentForModel } from "@/lib/ai/office-extract";
import { PPTX_MIME_TYPE } from "@/lib/attachments/presentation-types";
import type { ChatMessage } from "@/lib/types";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/uploads/attachment-fetch-policy", () => ({
  fetchAttachmentBytes: fetchMock,
}));
vi.mock("@/server/modules/document-parser/parse-in-worker", () => ({
  parseInWorker: vi.fn(() => Promise.resolve("text")),
  DocumentParseError: class extends Error {},
}));

const messages: ChatMessage[] = [
  {
    id: "1",
    role: "user",
    parts: [
      { type: "file", mediaType: DOCX_MIME_TYPE, url: "a" },
      { type: "file", mediaType: PPTX_MIME_TYPE, url: "b" },
    ],
  },
];

describe("attachOfficeContentForModel", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Uint8Array([1]));
  });

  it("gives documents and presentations one deadline", async () => {
    await attachOfficeContentForModel(messages, { canUseTemplate: true });

    const [first, second] = fetchMock.mock.calls.map(
      ([, { signal }]) => signal
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(second).toBe(first);
  });
});
