import { beforeEach, describe, expect, it, vi } from "vitest";

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock(
  "@/server/modules/document-parser/parse-in-worker",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/server/modules/document-parser/parse-in-worker")
    >()),
    runInWorker: runMock,
  })
);
vi.mock("@/lib/ai/document-images", () => ({
  loadDocumentImages: vi.fn(() => Promise.resolve(new Map())),
}));

import { createTemplatePptx } from "@/lib/ai/pptx/create-template-pptx";
import {
  isFailedTemplate,
  rememberFailedTemplate,
} from "@/lib/ai/pptx/template-guard";
import {
  assembleOnTemplate,
  describeTemplate,
} from "@/lib/ai/pptx/template-worker";
import { DocumentParseError } from "@/server/modules/document-parser/parse-in-worker";

const never = new AbortController().signal;
const bytes = new Uint8Array([1]);
const DESCRIPTION = {
  slide: { w: 10, h: 7.5 },
  fonts: { major: "Arial", minor: "Arial" },
  layouts: [
    {
      part: "l",
      type: "blank",
      name: "Blank",
      uses: 0,
      placeholders: [],
      colors: {
        background: "FFFFFF",
        light: "FFFFFF",
        text: "000000",
        body: "000000",
        accents: ["000000"],
      },
    },
  ],
  isDesignOnSlides: false,
};

describe("the template jobs", () => {
  beforeEach(() => {
    runMock.mockReset();
  });

  it("describes a stored file once", async () => {
    runMock.mockResolvedValue(DESCRIPTION);

    await describeTemplate(bytes, never, "stored-once");
    await describeTemplate(bytes, never, "stored-once");

    expect(runMock).toHaveBeenCalledTimes(1);
  });

  it("does not hold a deck too complex against the template", async () => {
    runMock.mockRejectedValue(new DocumentParseError("JobLimitError"));

    const failure = await assembleOnTemplate(
      { template: bytes, generated: bytes, title: "t", slides: [] },
      never
    ).catch((error: unknown) => error);
    rememberFailedTemplate("too-complex", failure);

    expect(failure).toMatchObject({ reason: "DeckTooComplexError" });
    expect(isFailedTemplate("too-complex")).toBe(false);
  });

  it("hands on no file over 30 MB", async () => {
    runMock.mockImplementation(({ kind }: { kind: string }) =>
      Promise.resolve(
        kind === "pptx-template"
          ? DESCRIPTION
          : {
              bytes: new Uint8Array(30 * 1024 * 1024 + 1),
              isPictureLost: false,
            }
      )
    );

    const outcome = await createTemplatePptx(
      { title: "T", slides: [{ layout: "title", title: "T" }] },
      { template: bytes }
    ).then(
      () => "handed on",
      (error: DocumentParseError) => error.reason
    );

    expect(outcome).toBe("OutputTooLargeError");
  });
});
