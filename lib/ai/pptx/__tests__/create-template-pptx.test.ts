// biome-ignore-all lint/performance/useTopLevelRegex: patterns read best beside the assertion
/** The real worker builds on each of the test templates. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadDocumentImagesMock } = vi.hoisted(() => ({
  loadDocumentImagesMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/document-images", () => ({
  loadDocumentImages: loadDocumentImagesMock,
}));

import { createTemplatePptx } from "@/lib/ai/pptx/create-template-pptx";
import type { Deck, DeckSlide } from "@/lib/ai/pptx/deck-schema";
import {
  changeFile,
  editEntry,
  findIntegrityProblems,
  readEntries,
  readTemplate,
  TEMPLATE_NAMES,
  type TemplateName,
} from "@/server/modules/document-parser/__tests__/pptx-files";

const IMAGE_URL = "https://blob.example/photo.png";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

const SLIDES: DeckSlide[] = [
  { layout: "title", title: "Итоги", subtitle: "Отчёт" },
  { layout: "section", title: "Раздел", subtitle: "Что получилось" },
  {
    layout: "bullets",
    title: "Главное <&>",
    bullets: ["Первый пункт", "Второй пункт"],
    notes: "Скажите\nпро рост",
  },
  {
    layout: "two_columns",
    title: "Сравнение",
    leftTitle: "Было",
    leftBullets: ["Медленно"],
    rightTitle: "Стало",
    rightBullets: ["Быстро"],
  },
  {
    layout: "table",
    title: "План",
    tableHeader: ["Этап", "Срок"],
    tableRows: [["Анализ", "Январь"]],
    caption: "Источник",
  },
  {
    layout: "chart",
    title: "Продажи",
    chartType: "bar",
    chartLabels: ["Январь", "Февраль"],
    chartSeries: [{ name: "Выручка", values: [10, 20] }],
  },
  {
    layout: "bullets",
    title: "Рядом",
    bullets: ["Пункт"],
    imageUrl: IMAGE_URL,
    imagePosition: "left",
  },
];

const SLIDE_PART = /slides\/slide\d+\.xml$/;
const NOTES_MASTER_PART = /notesMasters\/[^/]+\.xml$/;

const DECK: Deck = { title: "Итоги года", slides: SLIDES };

const build = async (name: TemplateName, deck: Deck = DECK) => {
  const result = await createTemplatePptx(deck, {
    template: readTemplate(name),
  });
  return { ...result, entries: await readEntries(result.buffer) };
};

const slideXml = (entries: Map<string, string>, number: number): string =>
  entries.get(`ppt/slides/slide${number}.xml`) ?? "";

describe("createTemplatePptx", { timeout: 30_000 }, () => {
  beforeEach(() => {
    loadDocumentImagesMock.mockResolvedValue(
      new Map([
        [IMAGE_URL, { data: PIXEL, format: "png", width: 1, height: 1 }],
      ])
    );
  });

  it.each(TEMPLATE_NAMES)("writes a whole package on %s", async (name) => {
    const { buffer, entries } = await build(name);

    expect(await findIntegrityProblems(buffer)).toEqual([]);
    expect(
      [...entries.keys()].filter((part) => SLIDE_PART.test(part))
    ).toHaveLength(SLIDES.length);
    expect(entries.get("[Content_Types].xml")).toContain(
      "presentationml.presentation.main+xml"
    );
  });

  it("leaves nothing of the old slides and of the author", async () => {
    const { entries } = await build("corporate-4x3.pptx");

    const everything = [...entries.values()].join("");
    expect(everything).not.toContain("Old secret");
    expect(everything).not.toContain("Old cell");
    expect(everything).not.toContain("Secret Author");
    expect(everything).not.toContain("Secret Editor");
    expect([...entries.keys()].join()).not.toContain("thumbnail");
  });

  it("drops linked pictures and local links but keeps web links", async () => {
    const { entries } = await build("corporate-4x3.pptx");

    const relations = [...entries]
      .filter(([name]) => name.endsWith(".rels"))
      .map(([, xml]) => xml)
      .join("");
    expect(relations).toContain("https://corp.example/");
    expect(relations).not.toContain("tracker.example");
    expect(relations).not.toContain("attacker.example");
  });

  it("puts titles and lists into the template's placeholders", async () => {
    const { entries } = await build("corporate-4x3.pptx");

    expect(slideXml(entries, 1)).toContain('<p:ph type="ctrTitle"/>');
    expect(slideXml(entries, 1)).toContain('<p:ph type="subTitle" idx="1"/>');
    expect(slideXml(entries, 3)).toContain('<p:ph type="title"/>');
    expect(slideXml(entries, 3)).toContain('<p:ph idx="1"/>');
    expect(slideXml(entries, 3)).toContain("Главное &lt;&amp;&gt;");
    // The template decides colours and, when the text fits, the size.
    expect(slideXml(entries, 3)).not.toContain("srgbClr");
    expect(slideXml(entries, 3)).not.toContain(" sz=");
    // Comparison: two headings and two bodies.
    // The four places of the columns, the title and the slide number.
    expect(slideXml(entries, 4).match(/<p:ph /g)).toHaveLength(6);
  });

  it("leaves no empty placeholder under a table or chart", async () => {
    const { entries } = await build("corporate-4x3.pptx");

    for (const number of [5, 6]) {
      // The title and the slide number.
      expect(slideXml(entries, number).match(/<p:ph /g)).toHaveLength(2);
      expect(slideXml(entries, number)).toContain('type="sldNum"');
      expect(slideXml(entries, number)).toContain("<p:graphicFrame");
    }
    expect(entries.get("ppt/charts/chart1.xml")).toContain('val="accent1"');
  });

  it("writes speaker notes on the template's notes master", async () => {
    const { entries } = await build("corporate-4x3.pptx");

    expect(entries.get("ppt/notesSlides/notesSlide1.xml")).toContain(
      "про рост"
    );
    expect(
      [...entries.keys()].filter((name) => NOTES_MASTER_PART.test(name))
    ).toEqual(["ppt/notesMasters/notesMaster1.xml"]);
    expect(entries.get("ppt/presentation.xml")).toContain("notesMasterId ");
  });

  it("brings its own notes master to a template without one", async () => {
    const { buffer, entries } = await build("dark-16x9.potx");

    expect(entries.has("ppt/notesMasters/notesMaster1.xml")).toBe(true);
    expect(await findIntegrityProblems(buffer)).toEqual([]);
  });

  it("keeps the template's picture apart from our own", async () => {
    const { entries } = await build("corporate-4x3.pptx");

    const media = [...entries.keys()].filter((name) =>
      name.startsWith("ppt/media/")
    );
    expect(media).toHaveLength(2);
  });

  it("does not take a chart name the template's master uses", async () => {
    // Arrange: a chart on the master, where ours would go.
    const chartType =
      "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
    const template = await changeFile(
      readTemplate("corporate-4x3.pptx"),
      async (zip) => {
        zip.file("ppt/charts/chart1.xml", "<master-chart/>");
        await editEntry(zip, "ppt/slideMasters/slideMaster1.xml", (xml) =>
          xml.replace(
            "</p:spTree>",
            '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="c"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame></p:spTree>'
          )
        );
        await editEntry(zip, "[Content_Types].xml", (xml) =>
          xml.replace(
            "</Types>",
            `<Override PartName="/ppt/charts/chart1.xml" ContentType="${chartType}"/></Types>`
          )
        );
        await editEntry(
          zip,
          "ppt/slideMasters/_rels/slideMaster1.xml.rels",
          (xml) =>
            xml.replace(
              "</Relationships>",
              '<Relationship Id="rIdChart" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>'
            )
        );
      }
    );

    // Act
    const { buffer } = await createTemplatePptx(DECK, { template });

    // Assert
    const entries = await readEntries(buffer);
    expect(entries.get("ppt/charts/chart1.xml")).toContain("<master-chart");
    expect(entries.get("ppt/charts/chart2.xml")).toContain("c:barChart");
    expect(await findIntegrityProblems(buffer)).toEqual([]);
  });

  it("writes a text colour only for a background the user set", async () => {
    const { entries } = await build("corporate-4x3.pptx", {
      title: "D",
      slides: [{ ...SLIDES[2], backgroundColor: "101830", textSize: 30 }],
    });

    const xml = slideXml(entries, 1);
    expect(xml).toContain('<a:srgbClr val="101830"/>');
    expect(xml).toContain('<a:srgbClr val="F4F2EA"/>');
    expect(xml).toContain("<a:buClr>");
    expect(xml).toContain('sz="3000"');
  });

  it("reports the deck colours and font it ignores, once", async () => {
    const { adjustments } = await build("corporate-4x3.pptx", {
      ...DECK,
      theme: "dark",
      accentColor: "FF0000",
      font: "Georgia",
    });

    // The fixture's master links a picture from outside the file.
    expect(adjustments).toEqual([
      expect.stringContaining("could not be kept"),
      "The template sets the colours and the font, so these were ignored: theme, accentColor, font.",
    ]);
  });

  it("says when the template has no layout for a slide", async () => {
    const { adjustments, entries } = await build("blank-only.pptx");

    expect(adjustments).toEqual([
      expect.stringContaining("the template has no layout"),
    ]);
    expect(slideXml(entries, 3)).toContain('txBox="1"');
    expect(slideXml(entries, 3)).not.toContain("<p:ph");
  });

  it("builds on the master the old slides used", async () => {
    const { entries } = await build("two-masters.pptx");

    const targetOf = (part: string, kind: string): string =>
      new RegExp(`Target="\\.\\./${kind}s/(${kind}\\d+\\.xml)"`).exec(
        entries.get(part) ?? ""
      )?.[1] ?? "";
    const layout = targetOf("ppt/slides/_rels/slide3.xml.rels", "slideLayout");
    const master = targetOf(
      `ppt/slideLayouts/_rels/${layout}.rels`,
      "slideMaster"
    );
    const theme = /Target="\.\.\/theme\/(theme\d+\.xml)"/.exec(
      entries.get(`ppt/slideMasters/_rels/${master}.rels`) ?? ""
    )?.[1];
    expect(entries.get(`ppt/theme/${theme}`)).toContain('val="C0392B"');
  });

  it("stops with the turn", async () => {
    await expect(
      createTemplatePptx(DECK, {
        template: readTemplate("corporate-4x3.pptx"),
        signal: AbortSignal.abort(),
      })
    ).rejects.toMatchObject({ reason: "aborted" });
  });
});
