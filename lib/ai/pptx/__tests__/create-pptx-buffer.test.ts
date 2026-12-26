import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock is hoisted above imports, so what it references must be too.
const { loadDocumentImagesMock, libraryCalls } = vi.hoisted(() => ({
  loadDocumentImagesMock: vi.fn(),
  libraryCalls: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/document-images", () => ({
  loadDocumentImages: loadDocumentImagesMock,
}));

// The real library, recording everything handed to it.
vi.mock("pptxgenjs", async (importActual) => {
  const { default: PptxGenJS } =
    await importActual<typeof import("pptxgenjs")>();
  type SlideMethod = "addImage" | "addChart" | "addText" | "addTable";

  class RecordingPptx extends PptxGenJS {
    constructor() {
      super();
      const addSlide = this.addSlide.bind(this);
      this.addSlide = ((options: { masterName: string }) => {
        const slide = addSlide(options);
        const methods: SlideMethod[] = [
          "addImage",
          "addChart",
          "addText",
          "addTable",
        ];
        for (const method of methods) {
          const original = (
            slide[method] as (...args: unknown[]) => typeof slide
          ).bind(slide);
          Object.assign(slide, {
            [method]: (...args: unknown[]) => {
              libraryCalls.push(args);
              return original(...args);
            },
          });
        }
        return slide;
      }) as typeof this.addSlide;
    }
  }

  return { default: RecordingPptx };
});

import { createPptxBuffer } from "../create-pptx-buffer";
import type { Deck, DeckSlide } from "../deck-schema";

type ZipArchive = {
  files: Record<string, unknown>;
  file: (name: string) => {
    async: ((type: "string") => Promise<string>) &
      ((type: "nodebuffer") => Promise<Buffer>);
  };
};

type Zip = { loadAsync: (data: Buffer) => Promise<ZipArchive> };

// jszip is a dependency of pptxgenjs, not of the app: resolve it from there.
const jszip = createRequire(
  createRequire(import.meta.url).resolve("pptxgenjs")
)("jszip") as Zip;

const IMAGE_URL = "https://blob.example/photo.png";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

const SLIDES: DeckSlide[] = [
  { layout: "title", title: "Итоги года", subtitle: "Отчёт команды" },
  { layout: "section", title: "Раздел первый" },
  {
    layout: "bullets",
    title: "Главное",
    bullets: ["Первый пункт", "Второй пункт"],
    notes: "Скажите про рост",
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
    title: "Цены",
    tableHeader: ["Товар", "Цена"],
    tableRows: [["Чай", "100 ₽"]],
    caption: "Источник: склад",
  },
  {
    layout: "chart",
    title: "Продажи",
    chartType: "bar",
    chartLabels: ["Январь", "Февраль"],
    chartSeries: [{ name: "Выручка", values: [10, 20] }],
  },
  {
    layout: "image",
    title: "Фото",
    imageUrl: IMAGE_URL,
    caption: "Наш офис",
  },
];

const NUMBERED_SLIDE_XML = /^ppt\/slides\/slide\d+\.xml$/;
const XML_PART = /\.(xml|rels)$/;
const CHART_PART = /ppt\/charts\/chart.*xml/;
const INNER_MARGIN = /lIns="[1-9]/;
const SHAPE_LEFT = /<a:off x="(\d+)"/g;
const PICTURE_SIZE = /<p:pic>.*<a:ext cx="(\d+)" cy="(\d+)"/s;
const XML_DECLARATION = /<\?xml[^>]*\?>/;
const LAYOUT_NAME = /slideLayout\d+\.xml/;
const TEXT_RUN = /<a:t>([^<]*)<\/a:t>/g;
const BARE_AMPERSAND = /&(?!amp;|lt;|gt;|quot;|apos;|#)/;
const ILLEGAL_IN_XML =
  /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)(?:\s+[\w:.-]+="[^"<]*")*\s*(\/?)>/g;

/** Tags balance, attributes are quoted, no bare markup characters. */
const isWellFormed = (xml: string): boolean => {
  const body = xml.replace(XML_DECLARATION, "");
  if (BARE_AMPERSAND.test(body) || ILLEGAL_IN_XML.test(body)) {
    return false;
  }
  const open: string[] = [];
  for (const [, closing, name, selfClosing] of body.matchAll(TAG)) {
    if (closing) {
      if (open.pop() !== name) {
        return false;
      }
    } else if (!selfClosing) {
      open.push(name);
    }
  }
  return open.length === 0 && !body.replace(TAG, "").includes("<");
};

const build = async (deck: Deck): Promise<ZipArchive> =>
  await jszip.loadAsync((await createPptxBuffer(deck)).buffer);

const readPart = async (zip: ZipArchive, name: string): Promise<string> =>
  await zip.file(name).async("string");

const slideNames = (zip: ZipArchive): string[] =>
  Object.keys(zip.files).filter((name) => NUMBERED_SLIDE_XML.test(name));

const readSlide = (zip: ZipArchive, number: number): Promise<string> =>
  readPart(zip, `ppt/slides/slide${number}.xml`);

const textsOf = (xml: string): string[] =>
  Array.from(xml.matchAll(TEXT_RUN), ([, text]) => text);

const findMalformedParts = async (zip: ZipArchive): Promise<string[]> => {
  const names = Object.keys(zip.files).filter((name) => XML_PART.test(name));
  const results = await Promise.all(
    names.map(async (name) =>
      isWellFormed(await readPart(zip, name)) ? null : name
    )
  );
  return results.filter((name) => name !== null);
};

const WORKBOOK = /\.xlsx$/;
const TABLE_PART = /^xl\/tables\/.*\.xml$/;
const TABLE_REF = / ref="([^"]*)"/;
const CELL_RANGE = /^[A-Z]+\d+:[A-Z]+\d+$/;
const OVERRIDE_PART = /PartName="\/([^"]+)"/g;
const PARAGRAPH = /<a:p>.*?<\/a:p>/gs;

const paragraphsOf = (xml: string): string[][] =>
  Array.from(xml.match(PARAGRAPH) ?? [], textsOf).filter(
    (texts) => texts.length > 0
  );

const readTableRefs = async (zip: ZipArchive): Promise<string[]> => {
  const workbooks = Object.keys(zip.files).filter((n) => WORKBOOK.test(n));
  return await Promise.all(
    workbooks.map(async (name) => {
      const sheets = await jszip.loadAsync(
        await zip.file(name).async("nodebuffer")
      );
      const table = Object.keys(sheets.files).find((n) => TABLE_PART.test(n));
      const xml = await readPart(sheets, table ?? "");
      return xml.match(TABLE_REF)?.[1] ?? "";
    })
  );
};

const hasPathKey = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  Object.entries(value).some(
    ([key, entry]) => key === "path" || hasPathKey(entry)
  );

describe("createPptxBuffer", () => {
  beforeEach(() => {
    libraryCalls.length = 0;
    loadDocumentImagesMock.mockReset();
    loadDocumentImagesMock.mockResolvedValue(
      new Map([
        [IMAGE_URL, { data: PIXEL, width: 400, height: 200, format: "png" }],
      ])
    );
  });

  it("writes every layout with its text, notes, table and chart", async () => {
    const zip = await build({ title: "Отчёт", slides: SLIDES });

    expect(slideNames(zip)).toHaveLength(SLIDES.length);
    const all = await Promise.all(
      SLIDES.map((_, index) => readSlide(zip, index + 1))
    );
    const texts = all.flatMap(textsOf);
    for (const text of [
      "Итоги года",
      "Отчёт команды",
      "Раздел первый",
      "Первый пункт",
      "Было",
      "Быстро",
      "100 ₽",
      "Источник: склад",
      "Наш офис",
    ]) {
      expect(texts).toContain(text);
    }
    expect(all[4]).toContain("<a:tbl>");
    expect(Object.keys(zip.files)).toEqual(
      expect.arrayContaining([expect.stringMatching(CHART_PART)])
    );
    expect(await readPart(zip, "ppt/notesSlides/notesSlide3.xml")).toContain(
      "Скажите про рост"
    );
    expect(await readPart(zip, "docProps/core.xml")).toContain("Отчёт");
    expect(await findMalformedParts(zip)).toEqual([]);
  });

  it("writes parts that Keynote and PowerPoint accept", async () => {
    const chart = SLIDES[5];

    const zip = await build({
      title: "D",
      slides: [
        ...SLIDES,
        { ...chart, chartType: "line" },
        { ...chart, chartType: "pie" },
      ],
    });

    const refs = await readTableRefs(zip);
    expect(refs).toHaveLength(3);
    for (const ref of refs) {
      expect(ref).toMatch(CELL_RANGE);
    }
    const types = await readPart(zip, "[Content_Types].xml");
    const overrides = Array.from(
      types.matchAll(OVERRIDE_PART),
      ([, part]) => part
    );
    expect(overrides).toContain("ppt/slideMasters/slideMaster1.xml");
    expect(overrides.filter((part) => !(part in zip.files))).toEqual([]);
  });

  it("gives every line of the notes and of a cell its paragraph", async () => {
    const zip = await build({
      title: "D",
      slides: [
        {
          layout: "table",
          title: "T",
          tableHeader: ["a"],
          tableRows: [["раз\r\nдва"]],
          notes: "первая\nвторая & третья",
        },
      ],
    });

    expect(
      paragraphsOf(await readPart(zip, "ppt/notesSlides/notesSlide1.xml"))
    ).toEqual(expect.arrayContaining([["первая"], ["вторая &amp; третья"]]));
    expect(paragraphsOf(await readSlide(zip, 1))).toEqual(
      expect.arrayContaining([["раз"], ["два"]])
    );
  });

  it("colours a single series in one colour", async () => {
    const zip = await build({ title: "D", slides: [SLIDES[5]] });
    const name = Object.keys(zip.files).find((n) => CHART_PART.test(n)) ?? "";

    const xml = await readPart(zip, name);

    expect(xml).toContain('val="C28A00"');
    expect(xml).not.toContain('val="2F6FB0"');
  });

  it("is yellow only on title and section slides in the color theme", async () => {
    const zip = await build({ title: "D", theme: "color", slides: SLIDES });

    // The background sits in the layout each slide refers to.
    const backgrounds = await Promise.all(
      [1, 2, 3].map(async (number) => {
        const rels = await readPart(
          zip,
          `ppt/slides/_rels/slide${number}.xml.rels`
        );
        const [layout] = rels.match(LAYOUT_NAME) ?? [""];
        return await readPart(zip, `ppt/slideLayouts/${layout}`);
      })
    );
    expect(backgrounds.map((xml) => xml.includes("F7CF3C"))).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("draws an empty bullets slide as a section slide", async () => {
    const zip = await build({
      title: "D",
      slides: [{ layout: "bullets", title: "Пусто" }],
    });

    expect(await readSlide(zip, 1)).not.toContain('type="slidenum"');
  });

  it("fills padded header cells and names unnamed series", async () => {
    const zip = await build({
      title: "D",
      slides: [
        {
          layout: "table",
          title: "T",
          tableHeader: ["a"],
          tableRows: [["1", "2"]],
        },
        {
          layout: "chart",
          title: "C",
          chartType: "bar",
          chartLabels: ["x"],
          chartSeries: [
            { name: "", values: [1] },
            { name: "", values: [2] },
          ],
        },
      ],
    });

    const fills = (await readSlide(zip, 1)).split('val="F8E7A0"').length - 1;
    expect(fills).toBe(2);
    const name = Object.keys(zip.files).find((n) => CHART_PART.test(n)) ?? "";
    const xml = await readPart(zip, name);
    expect(xml).toContain("<c:v>1</c:v>");
    expect(xml).toContain("<c:v>2</c:v>");
  });

  it("numbers content slides but not title and section slides", async () => {
    const zip = await build({ title: "D", slides: SLIDES });

    expect(await readSlide(zip, 1)).not.toContain('type="slidenum"');
    expect(await readSlide(zip, 2)).not.toContain('type="slidenum"');
    expect(await readSlide(zip, 3)).toContain('type="slidenum"');
  });

  it("aligns bullet markers with the title's left edge", async () => {
    const zip = await build({ title: "D", slides: [SLIDES[2]] });
    const xml = await readSlide(zip, 1);

    const lefts = Array.from(xml.matchAll(SHAPE_LEFT), ([, x]) => x);
    // Group, title, accent bar, list.
    const [, titleLeft, , listLeft] = lefts;
    expect(listLeft).toBe(titleLeft);
    expect(xml).not.toMatch(INNER_MARGIN);
    expect(xml).toContain('marL="279400" indent="-279400"');
  });

  it("continues long content on further slides with the same title", async () => {
    const bullets = Array.from(
      { length: 40 },
      (_, index) => `Пункт номер ${index} про рост выручки в регионах страны`
    );

    const zip = await build({
      title: "D",
      slides: [{ layout: "bullets", title: "Много", bullets, notes: "once" }],
    });

    const count = slideNames(zip).length;
    expect(count).toBeGreaterThan(1);
    const perSlide = await Promise.all(
      Array.from({ length: count }, (_, index) => readSlide(zip, index + 1))
    );
    const texts = perSlide.map(textsOf);
    expect(texts.every((slide) => slide.includes("Много"))).toBe(true);
    expect(
      texts.flat().filter((text) => text.startsWith("Пункт номер"))
    ).toEqual(bullets);
    expect(
      await readPart(zip, "ppt/notesSlides/notesSlide2.xml")
    ).not.toContain("once");
  });

  it("repeats the header on a continued table", async () => {
    const tableRows = Array.from({ length: 30 }, (_, index) => [`r${index}`]);

    const zip = await build({
      title: "D",
      slides: [
        { layout: "table", title: "T", tableHeader: ["Шапка"], tableRows },
      ],
    });

    const count = slideNames(zip).length;
    expect(count).toBeGreaterThan(1);
    for (let number = 1; number <= count; number += 1) {
      expect(textsOf(await readSlide(zip, number))).toContain("Шапка");
    }
  });

  it("escapes markup and drops characters XML forbids", async () => {
    const hostile = "A & B <c> \"d\" 'e' 🚀 ₽\u0001\u000B\uD800 end";
    const safe = "A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos; 🚀 ₽  end";

    const zip = await build({
      title: hostile,
      slides: [
        {
          layout: "bullets",
          title: hostile,
          bullets: [hostile],
          notes: hostile,
        },
        {
          layout: "table",
          title: "t",
          tableHeader: [hostile],
          tableRows: [[hostile]],
        },
        {
          layout: "chart",
          title: "c",
          chartType: "pie",
          chartLabels: [hostile],
          chartSeries: [{ name: hostile, values: [1] }],
        },
        {
          layout: "image",
          title: "i",
          imageUrl: IMAGE_URL,
          caption: hostile,
        },
      ],
    });

    expect(textsOf(await readSlide(zip, 1))).toContain(safe);
    expect(await findMalformedParts(zip)).toEqual([]);
    const workbook = Object.keys(zip.files).find((n) => n.endsWith(".xlsx"));
    const sheets = await jszip.loadAsync(
      await zip.file(workbook ?? "").async("nodebuffer")
    );
    expect(await findMalformedParts(sheets)).toEqual([]);
  });

  it("hands the library image bytes and never a path", async () => {
    const zip = await build({ title: "D", slides: SLIDES });

    expect(loadDocumentImagesMock).toHaveBeenCalledWith([IMAGE_URL]);
    expect(libraryCalls.length).toBeGreaterThan(0);
    expect(libraryCalls.some(hasPathKey)).toBe(false);
    const xml = await readSlide(zip, 7);
    expect(xml).toContain('descr="Наш офис"');
    // 2:1, as the source image.
    const [, width, height] = xml.match(PICTURE_SIZE) ?? [];
    expect(Number(width) / Number(height)).toBeCloseTo(2, 2);
  });

  it("keeps the title and caption when an image cannot be loaded", async () => {
    loadDocumentImagesMock.mockResolvedValue(new Map());

    const { buffer, missingImageSlides } = await createPptxBuffer({
      title: "D",
      slides: [SLIDES[0], SLIDES[6]],
    });
    const xml = await readSlide(await jszip.loadAsync(buffer), 2);

    expect(missingImageSlides).toEqual([2]);
    expect(xml).not.toContain("<p:pic>");
    expect(textsOf(xml)).toEqual(expect.arrayContaining(["Фото", "Наш офис"]));
  });
});
