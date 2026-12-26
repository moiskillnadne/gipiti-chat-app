// The presentation jobs of the real worker, on honest and hostile files.

import { describe, expect, it } from "vitest";

import {
  parseInWorker,
  runInWorker,
} from "@/server/modules/document-parser/parse-in-worker";
import { changeFile, editEntry, readTemplate } from "./pptx-files";
import { zipOf } from "./zip-of";

const MEGABYTE = 1024 * 1024;

const textOf = (bytes: Uint8Array, maxChars = 10_000): Promise<string> =>
  parseInWorker({
    kind: "pptx-text",
    bytes,
    maxChars,
    priority: "turn",
    signal: AbortSignal.timeout(20_000),
  });

type Description = {
  slide: { w: number; h: number };
  fonts: { major: string; minor: string };
  layouts: {
    type: string;
    placeholders: { type: string; fontSize: number; rect: unknown }[];
    colors: { background: string; text: string; accents: string[] };
  }[];
};

const describeFile = async (bytes: Uint8Array): Promise<Description> =>
  (await runInWorker({
    kind: "pptx-template",
    bytes,
    priority: "turn",
    signal: AbortSignal.timeout(20_000),
  })) as Description;

const corporate = () => readTemplate("corporate-4x3.pptx");

describe("presentation text", { timeout: 30_000 }, () => {
  it("reads titles, texts, tables and notes slide by slide", async () => {
    const text = await textOf(corporate());

    expect(text).toBe(
      [
        "Слайд 1\nЗаголовок: Old secret slide 1\nOld secret text\nЗаметки докладчика: Old secret note",
        "Слайд 2\nЗаголовок: Old secret slide 2\nOld secret text\n[изображение]\n| Old cell |  |\n|  |  |\nЗаметки докладчика: Old secret note",
      ].join("\n\n")
    );
  });

  it("gives the same text every time", async () => {
    expect(await textOf(corporate())).toBe(await textOf(corporate()));
  });

  it("cuts a long text just past the limit", async () => {
    expect(await textOf(corporate(), 20)).toHaveLength(22);
  });
});

describe("template description", { timeout: 30_000 }, () => {
  it("has the size, fonts, placeholders and colours", async () => {
    const description = await describeFile(corporate());

    expect(description.slide).toEqual({ w: 10, h: 7.5 });
    expect(description.fonts).toEqual({ major: "Georgia", minor: "Verdana" });
    const content = description.layouts.find(({ type }) => type === "obj");
    expect(content?.colors.accents[0]).toBe("0A5FFF");
    // Place and size are inherited from the master.
    expect(content?.placeholders[0]).toMatchObject({
      type: "title",
      fontSize: 44,
      rect: { x: 0.5 },
    });
  });

  it("reads colours through the master's colour map", async () => {
    const description = await describeFile(readTemplate("dark-16x9.potx"));

    expect(description.layouts[0].colors).toMatchObject({
      background: "101418",
      text: "F5F7FA",
    });
  });

  it("describes the master the slides use", async () => {
    const description = await describeFile(readTemplate("two-masters.pptx"));

    expect(description.layouts).toHaveLength(2);
    expect(description.layouts[0].colors.accents[0]).toBe("C0392B");
  });
});

describe("a presentation that is refused", { timeout: 30_000 }, () => {
  it.each([
    [
      "a document type in a slide",
      "ppt/slides/slide1.xml",
      (xml: string) => xml.replace("?>", '?><!DOCTYPE x [<!ENTITY a "aaaa">]>'),
    ],
    [
      "macros",
      "[Content_Types].xml",
      (xml: string) =>
        xml.replace(
          "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
          "application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"
        ),
    ],
    [
      "broken XML",
      "ppt/presentation.xml",
      (xml: string) => xml.slice(0, xml.length / 2),
    ],
    [
      "a part too large to parse",
      "ppt/slides/slide1.xml",
      (xml: string) =>
        xml.replace("</p:sld>", `<!--${"x".repeat(5 * MEGABYTE)}--></p:sld>`),
    ],
  ])("has %s", async (_name, entry, edit) => {
    const bytes = await changeFile(corporate(), (zip) =>
      editEntry(zip, entry, edit)
    );

    await expect(textOf(bytes)).rejects.toMatchObject({
      reason: "PresentationRefusedError",
    });
  });

  it.each([
    ["is not a zip", new TextEncoder().encode("D0CF11E0 old binary .ppt")],
    [
      "inflates too far",
      zipOf([["ppt/media/a.bin", "0".repeat(129 * MEGABYTE)]]),
    ],
    [
      "has too many entries",
      zipOf(
        Array.from({ length: 5001 }, (_, i): [string, string] => [`${i}`, ""])
      ),
    ],
    [
      "names an entry twice",
      zipOf([
        ["ppt/a.xml", "<a/>"],
        ["PPT/A.XML", "<b/>"],
      ]),
    ],
  ])("%s", async (_name, bytes) => {
    await expect(textOf(bytes)).rejects.toMatchObject({
      reason: "ZipRefusedError",
    });
  });

  it("is a .docx", async () => {
    const bytes = zipOf([["[Content_Types].xml", "<Types/>"]]);

    await expect(describeFile(bytes)).rejects.toMatchObject({
      reason: "PresentationRefusedError",
    });
  });
});
