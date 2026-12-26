import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadDocumentImagesMock } = vi.hoisted(() => ({
  loadDocumentImagesMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/document-images", () => ({
  loadDocumentImages: loadDocumentImagesMock,
}));

import { createPptxBuffer } from "@/lib/ai/pptx/create-pptx-buffer";
import type { Deck, DeckSlide } from "@/lib/ai/pptx/deck-schema";

type ZipArchive = {
  files: Record<string, unknown>;
  file: (name: string) => { async: (type: "string") => Promise<string> };
};

type Zip = { loadAsync: (data: Buffer) => Promise<ZipArchive> };

// jszip is a dependency of pptxgenjs, not of the app: resolve it from there.
const jszip = createRequire(
  createRequire(import.meta.url).resolve("pptxgenjs")
)("jszip") as Zip;

const CHART_PART = /^ppt\/charts\/chart\d+\.xml$/;
const LAYOUT_NAME = /slideLayout\d+\.xml/;
const UNREADABLE_NOTE = /^Slides 2, 4: textColor #FEFEFE cannot be read/;
const ALL_SLIDES_NOTE = /^All slides: /;

const list: DeckSlide = {
  layout: "bullets",
  title: "Заголовок",
  bullets: ["Пункт"],
};

const build = async (
  deck: Omit<Deck, "title">
): Promise<{ zip: ZipArchive; adjustments: string[] }> => {
  const { buffer, adjustments } = await createPptxBuffer({
    title: "D",
    ...deck,
  });
  return { zip: await jszip.loadAsync(buffer), adjustments };
};

const readPart = (zip: ZipArchive, name: string): Promise<string> =>
  zip.file(name).async("string");

const readSlide = (zip: ZipArchive, number: number): Promise<string> =>
  readPart(zip, `ppt/slides/slide${number}.xml`);

/** The layout a slide takes its background and number from. */
const readLayout = async (zip: ZipArchive, number: number): Promise<string> => {
  const rels = await readPart(zip, `ppt/slides/_rels/slide${number}.xml.rels`);
  const [layout] = rels.match(LAYOUT_NAME) ?? [""];
  return await readPart(zip, `ppt/slideLayouts/${layout}`);
};

describe("a styled deck", () => {
  beforeEach(() => {
    loadDocumentImagesMock.mockReset();
    loadDocumentImagesMock.mockResolvedValue(new Map());
  });

  it("uses the deck's colours and font everywhere", async () => {
    const { zip, adjustments } = await build({
      accentColor: "#0A5FFF",
      font: "georgia",
      slides: [
        list,
        {
          layout: "chart",
          title: "C",
          chartType: "bar",
          chartLabels: ["a"],
          chartSeries: [{ name: "s", values: [1] }],
        },
      ],
    });
    const chart = Object.keys(zip.files).find((n) => CHART_PART.test(n)) ?? "";

    expect(adjustments).toEqual([]);
    for (const xml of [await readSlide(zip, 1), await readPart(zip, chart)]) {
      expect(xml).toContain('val="0A5FFF"');
      expect(xml).toContain('typeface="Georgia"');
      expect(xml).not.toContain('typeface="Arial"');
    }
  });

  it("gives a slide its own background and keeps the others", async () => {
    const { zip } = await build({
      slides: [list, { ...list, backgroundColor: "0B1F44" }, list],
    });

    const layouts = await Promise.all([1, 2, 3].map((n) => readLayout(zip, n)));

    expect(layouts.map((xml) => xml.includes('val="0B1F44"'))).toEqual([
      false,
      true,
      false,
    ]);
    expect(await readSlide(zip, 2)).toContain('type="slidenum"');
  });

  it("aligns the title, the list and the bar", async () => {
    const { zip } = await build({ slides: [{ ...list, align: "center" }] });

    const xml = await readSlide(zip, 1);

    expect(xml.split('algn="ctr"').length - 1).toBeGreaterThanOrEqual(2);
    // The bar is centred under the title.
    expect(xml).toContain(`<a:off x="${Math.round(6.115 * 914_400)}"`);
  });

  it("names the output slides of each adjustment once", async () => {
    const low = { ...list, textColor: "FEFEFE" };

    const { adjustments } = await build({
      font: "Comic Sans MS",
      slides: [list, low, list, low],
    });

    expect(adjustments).toEqual([
      expect.stringContaining('"Comic Sans MS" is not one of the checked'),
      expect.stringMatching(UNREADABLE_NOTE),
    ]);
  });

  it("says all slides for a deck-wide replacement", async () => {
    const { adjustments } = await build({
      textColor: "FEFEFE",
      slides: [list, list],
    });

    expect(adjustments).toEqual([expect.stringMatching(ALL_SLIDES_NOTE)]);
  });

  it("keeps a hostile font name out of the XML", async () => {
    const { zip } = await build({
      font: 'x"/><a:evil a="',
      slides: [list],
    });

    expect(await readSlide(zip, 1)).not.toContain("<a:evil");
  });
});
