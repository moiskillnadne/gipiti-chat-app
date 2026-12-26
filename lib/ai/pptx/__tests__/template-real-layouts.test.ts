/**
 * Layouts as real exports have them: one type for all, in any order, with
 * pictures off the slide and titles anywhere.
 */

import { describe, expect, it } from "vitest";

import { planPages } from "@/lib/ai/pptx/plan-pages";
import { createTemplateDesigner } from "@/lib/ai/pptx/template-layouts";
import { textShapeXml } from "@/lib/ai/pptx/template-shapes";
import { toAssemblySlide } from "@/lib/ai/pptx/template-slide";
import { resolveTemplateStyle } from "@/lib/ai/pptx/template-style";
import type {
  LayoutColors,
  LayoutInfo,
  PlaceholderInfo,
  TemplateDescription,
} from "@/lib/ai/pptx/template-types";

const SLIDE = { w: 14, h: 10 };
const COLORS: LayoutColors = {
  background: "FFFFFF",
  light: "FFFFFF",
  text: "000000",
  body: "000000",
  accents: ["0A5FFF", "FF6B35", "FFFFFF", "000000", "123456", "654321"],
};

const holder = (
  type: string,
  [x, y, w, h]: number[],
  extra: Partial<PlaceholderInfo> = {}
): PlaceholderInfo => ({
  type,
  idx: null,
  rect: { x, y, w, h },
  fontSize: type === "title" ? 40 : 24,
  isCaps: false,
  color: "000000",
  inset: { w: 0.2, h: 0.1 },
  fontScale: 1,
  isVertical: false,
  ...extra,
});

const layout = (
  name: string,
  placeholders: PlaceholderInfo[],
  extra: Partial<LayoutInfo> = {}
): LayoutInfo => ({
  part: name,
  type: "tx",
  name,
  uses: 0,
  placeholders,
  colors: COLORS,
  ...extra,
});

const designWith = (...layouts: LayoutInfo[]) =>
  createTemplateDesigner({
    slide: SLIDE,
    fonts: { major: "Arial", minor: "Arial" },
    layouts,
    isDesignOnSlides: false,
  } satisfies TemplateDescription);

const TITLE = holder("title", [1, 0.3, 12, 2]);
const BODY = holder("body", [1, 3, 12, 6], { idx: 1 });
const PICTURE = holder("pic", [-1.6, 0, 16, 9], { idx: 21 });

const PHOTO = layout("Title & Photo", [TITLE, PICTURE, BODY]);
const LIST = layout("Title & Bullets", [TITLE, BODY]);

const bullets = { layout: "bullets" as const, title: "t", bullets: ["a"] };
const table = {
  layout: "table" as const,
  title: "t",
  tableHeader: ["a"],
  tableRows: [["1"]],
};
const cover = { layout: "title" as const, title: "t", subtitle: "s" };

describe("choosing among layouts of one type", () => {
  it("passes over the picture layout that comes first", () => {
    const designFor = designWith(PHOTO, LIST);

    expect(designFor(bullets).layout.name).toBe("Title & Bullets");
    expect(designFor(table).layout.name).toBe("Title & Bullets");
  });

  it("leaves a subtitle line out of the content", () => {
    const line = holder("body", [1, 2.4, 12, 0.6], { idx: 21 });

    const design = designWith(
      layout("Bullets", [BODY]),
      layout("With line", [TITLE, line, BODY])
    )(bullets);

    expect(design.layout.name).toBe("With line");
    expect(design.body?.idx).toBe(1);
  });

  it("takes a title alone for a table when there is no body", () => {
    const design = designWith(
      layout("Photo", [PICTURE]),
      layout("Title Only", [TITLE])
    )(table);

    expect(design.layout.name).toBe("Title Only");
    expect(design.geometry.body.y).toBeGreaterThanOrEqual(2.3);
  });

  it("never gives a picture placeholder text", () => {
    const design = designWith(layout("Photo", [TITLE, PICTURE]))(bullets);

    expect(design.body).toBeUndefined();
    expect(design.columns).toBeUndefined();
  });

  it("uses no vertical layout", () => {
    const vertical = holder("body", [1, 3, 12, 6], { isVertical: true });

    const design = designWith(
      layout("Vertical", [TITLE, vertical]),
      LIST
    )(bullets);

    expect(design.layout.name).toBe("Title & Bullets");
  });

  it("falls back to the layout the template itself uses most", () => {
    const design = designWith(
      layout("Blank", []),
      layout("Dark", [], { uses: 7 })
    )(bullets);

    expect(design.layout.name).toBe("Dark");
    expect(design.isOwnArrangement).toBe(true);
  });
});

const isOnSlide = ({ x, y, w, h }: { [key: string]: number }): boolean =>
  x >= 0 && y >= 0 && x + w <= SLIDE.w && y + h <= SLIDE.h;

describe("where things go", () => {
  it.each([
    ["at the bottom", [1, 7.5, 12, 2]],
    ["in the middle", [1, 3.5, 12, 2]],
    ["at a side", [0.5, 1, 4, 8]],
  ])("keeps content clear of a title %s", (_name, box) => {
    const design = designWith(layout("Title Only", [holder("title", box)]))(
      table
    );
    const { body, title } = design.geometry;

    const isApart =
      body.y >= title.y + title.h ||
      body.y + body.h <= title.y ||
      body.x >= title.x + title.w ||
      body.x + body.w <= title.x;

    expect(isApart).toBe(true);
    expect(isOnSlide(body)).toBe(true);
  });

  it("clips a placeholder that starts off the slide", () => {
    const wide = holder("body", [-0.6, 3, 15, 6], { idx: 1 });

    const { geometry } = designWith(layout("Wide", [TITLE, wide]))(table);

    expect(isOnSlide(geometry.body)).toBe(true);
  });

  it("takes for a subtitle the larger field nearest the title", () => {
    const date = holder("body", [1, 0.2, 4, 0.4], { idx: 10 });
    const subtitle = holder("body", [1, 6.2, 12, 1.5], { idx: 11 });
    const footer = holder("body", [1, 9, 12, 1.5], { idx: 12 });
    const title = holder("ctrTitle", [1, 3, 12, 3]);

    const design = designWith(layout("Title", [title, date, footer, subtitle]))(
      cover
    );

    expect(design.subtitle?.idx).toBe(11);
  });

  it("puts a subtitle with no field of its own under the title", () => {
    const { geometry } = designWith(
      layout("Section", [holder("title", [1, 4, 12, 2])])
    )({ ...cover, layout: "section" });

    expect(geometry.subtitle.y).toBeGreaterThan(6);
  });

  it("numbers content slides and not the cover", () => {
    const number = holder("sldNum", [13, 9.4, 0.6, 0.4], { idx: 12 });
    const designFor = designWith(
      layout("Title", [holder("ctrTitle", [1, 3, 12, 3]), number]),
      layout("List", [TITLE, BODY, number])
    );

    expect(designFor(bullets).number?.idx).toBe(12);
    expect(designFor(cover).number).toBeUndefined();
  });

  it("keeps a body's own place when headings are joined to it", () => {
    const headed = layout("Comparison", [
      TITLE,
      holder("body", [1, 2.5, 5, 0.8], { idx: 1 }),
      holder("body", [1, 3.5, 5, 5], { idx: 2 }),
      holder("body", [8, 2.5, 5, 0.8], { idx: 3 }),
      holder("body", [8, 3.5, 5, 5], { idx: 4 }),
    ]);

    const design = designWith(headed)({
      layout: "two_columns",
      title: "t",
      leftBullets: ["a"],
      rightBullets: ["b"],
    });

    expect(design.columns?.bodies[0].rect.y).toBe(3.5);
    expect(design.geometry.columns?.[0].y).toBe(2.5);
  });
});

describe("how much fits", () => {
  it("counts the template's spacing between paragraphs", () => {
    const spaced = holder("body", [1, 3, 12, 6], {
      idx: 1,
      fontSize: 24,
      spaceBefore: { points: 40 },
    });
    const deck = {
      title: "D",
      slides: [
        { ...bullets, bullets: Array.from({ length: 8 }, () => "Пункт") },
      ],
    };
    const pagesOn = (body: PlaceholderInfo): number =>
      planPages(deck, new Set(), designWith(layout("L", [TITLE, body]))).length;

    expect(pagesOn(spaced)).toBeGreaterThan(pagesOn(BODY));
  });

  it("counts a marker larger than the text", () => {
    const deck = {
      title: "D",
      slides: [
        { ...bullets, bullets: Array.from({ length: 12 }, () => "Пункт") },
      ],
    };
    const pagesOn = (body: PlaceholderInfo): number =>
      planPages(deck, new Set(), designWith(layout("L", [TITLE, body]))).length;

    expect(pagesOn({ ...BODY, bulletScale: 2.5 })).toBeGreaterThan(
      pagesOn(BODY)
    );
  });
});

describe("colours of what we write", () => {
  const styleOn = (colors: Partial<LayoutColors>, titleColor = "000000") =>
    resolveTemplateStyle(
      designWith(
        layout("L", [{ ...TITLE, color: titleColor }], {
          colors: { ...COLORS, ...colors },
        })
      )(table),
      {}
    );

  it("is light on a dark background with an ordinary colour map", () => {
    expect(styleOn({ background: "101830" }).palette.text).toBe("F4F2EA");
  });

  it("is light under a light title on a picture", () => {
    expect(styleOn({ background: null }, "F0F0F0").palette.text).toBe("F4F2EA");
  });

  it("stays dark under a title of a bright hue on a picture", () => {
    const style = styleOn({ background: null, body: "666666" }, "5B8FB0");

    expect(style.palette.text).toBe("666666");
  });

  it("does not claim text is readable on a picture", () => {
    expect(styleOn({ background: null }).isReadable).toBe(false);
    expect(styleOn({}).isReadable).toBe(true);
  });
});

describe("a centred list", () => {
  it("has no markers and no indent", () => {
    const xml = textShapeXml({
      paragraphs: ["a"],
      rect: BODY.rect ?? { x: 0, y: 0, w: 1, h: 1 },
      fontSize: 20,
      isList: true,
      align: "center",
    });

    expect(xml).toContain('<a:pPr marL="0" indent="0" algn="ctr"><a:buNone/>');
  });
});

describe("tight line spacing", () => {
  const tight = { lineSpacing: { share: 0.8 } };
  const slideXmlOf = (title: string, items: string[]): string => {
    const design = designWith(
      layout("L", [
        { ...TITLE, ...tight },
        { ...BODY, ...tight },
      ])
    );
    const deck = {
      title: "D",
      slides: [{ layout: "bullets" as const, title, bullets: items }],
    };
    const [page] = planPages(deck, new Set(), design);
    const slide = page.design as ReturnType<typeof design>;
    return toAssemblySlide(
      {
        page,
        design: slide,
        style: resolveTemplateStyle(slide, {}),
        images: new Map(),
      },
      { number: 1, hasFrame: false }
    ).shapes;
  };
  const LOOSENED = '<a:lnSpc><a:spcPct val="90000"/></a:lnSpc>';

  it("is loosened for text that takes more than one line", () => {
    const xml = slideXmlOf("Очень длинный заголовок ".repeat(4), ["a", "b"]);

    expect(xml.split(LOOSENED)).toHaveLength(4);
  });

  it("is left alone for a single line", () => {
    expect(slideXmlOf("Коротко", ["a"])).not.toContain("lnSpc");
  });
});
