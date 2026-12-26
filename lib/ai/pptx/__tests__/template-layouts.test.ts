import { describe, expect, it } from "vitest";

import { createTemplateDesigner } from "@/lib/ai/pptx/template-layouts";
import { resolveTemplateStyle } from "@/lib/ai/pptx/template-style";
import type {
  LayoutColors,
  LayoutInfo,
  PlaceholderInfo,
  TemplateDescription,
} from "@/lib/ai/pptx/template-types";

const COLORS: LayoutColors = {
  background: "FFFFFF",
  body: "000000",
  light: "FFFFFF",
  text: "000000",
  accents: ["0A5FFF", "FF6B35", "FFFFFF", "000000", "123456", "654321"],
};

const holder = (
  type: string,
  [x, y, w, h]: number[],
  idx: number | null = null
): PlaceholderInfo => ({
  type,
  idx,
  rect: { x, y, w, h },
  fontSize: type === "title" ? 40 : 28,
  isCaps: false,
  color: "000000",
  inset: { w: 0.2, h: 0.1 },
  fontScale: 1,
  isVertical: false,
});

const TITLE = holder("title", [0.5, 0.3, 9, 1.2]);

const layout = (
  name: string,
  type: string,
  placeholders: PlaceholderInfo[]
): LayoutInfo => ({
  part: `ppt/slideLayouts/${name}.xml`,
  type,
  name,
  uses: 0,
  placeholders,
  colors: COLORS,
});

const describeWith = (
  layouts: LayoutInfo[],
  slide = { w: 10, h: 7.5 }
): TemplateDescription => ({
  slide,
  fonts: { major: "Georgia", minor: "Calibri" },
  layouts,
  isDesignOnSlides: false,
});

const bullets = { layout: "bullets" as const, title: "t", bullets: ["a"] };
const columns = {
  layout: "two_columns" as const,
  title: "t",
  leftBullets: ["a"],
  rightBullets: ["b"],
};

describe("createTemplateDesigner", () => {
  it("chooses a layout by its type before its placeholders", () => {
    const designFor = createTemplateDesigner(
      describeWith([
        layout("other", "cust", [TITLE, holder("obj", [0.5, 2, 9, 4], 1)]),
        layout("content", "obj", [TITLE, holder("obj", [1, 2, 8, 4], 1)]),
      ])
    );

    const design = designFor(bullets);

    expect(design.layout.name).toBe("content");
    expect(design.geometry.body).toEqual({ x: 1, y: 2, w: 8, h: 4 });
    expect(design.ranges.body).toEqual({ max: 28, min: 14 });
    expect(design.isOwnArrangement).toBe(false);
  });

  it("chooses by placeholders when the types say nothing", () => {
    const designFor = createTemplateDesigner(
      describeWith([
        layout("cover", "cust", [
          holder("ctrTitle", [1, 2, 8, 2]),
          holder("subTitle", [1, 4.5, 8, 1], 1),
        ]),
        layout("pair", "cust", [
          TITLE,
          holder("body", [5.2, 2, 4, 4], 2),
          holder("body", [0.5, 2, 4, 4], 1),
        ]),
      ])
    );

    expect(designFor({ layout: "title", title: "t" }).layout.name).toBe(
      "cover"
    );
    const design = designFor(columns);
    expect(design.layout.name).toBe("pair");
    expect(design.columns?.bodies.map(({ idx }) => idx)).toEqual([1, 2]);
  });

  it("finds column headings over two bodies", () => {
    const designFor = createTemplateDesigner(
      describeWith([
        layout("compare", "twoTxTwoObj", [
          TITLE,
          holder("body", [0.5, 2, 4, 0.6], 1),
          holder("obj", [0.5, 2.7, 4, 3], 2),
          holder("body", [5.2, 2, 4, 0.6], 3),
          holder("obj", [5.2, 2.7, 4, 3], 4),
        ]),
      ])
    );

    const headed = designFor({ ...columns, leftTitle: "Было" });
    const bare = designFor(columns);

    expect(headed.columns?.headings?.map(({ idx }) => idx)).toEqual([1, 3]);
    expect(headed.geometry.columns?.[0].y).toBe(2.7);
    // Without headings the bodies take their room as well.
    expect(bare.geometry.columns?.[0]).toMatchObject({ y: 2, h: 3.7 });
  });

  it.each([[{ w: 10, h: 7.5 }], [{ w: 13.33, h: 7.5 }], [{ w: 7.5, h: 10 }]])(
    "keeps its own arrangement on a %o slide",
    (slide) => {
      const designFor = createTemplateDesigner(
        describeWith([layout("blank", "blank", [])], slide)
      );

      const design = designFor(bullets);

      expect(design.isOwnArrangement).toBe(true);
      expect(design.title).toBeUndefined();
      for (const rect of [design.geometry.title, design.geometry.body]) {
        expect(rect.x + rect.w).toBeLessThanOrEqual(slide.w);
        expect(rect.y + rect.h).toBeLessThanOrEqual(slide.h);
      }
    }
  );
});

const DESIGN = createTemplateDesigner(
  describeWith([
    layout("content", "obj", [TITLE, holder("obj", [0.5, 2, 9, 4], 1)]),
  ])
)(bullets);

describe("resolveTemplateStyle", () => {
  it("leaves the text to the template and names theme colours", () => {
    const style = resolveTemplateStyle(DESIGN, {});

    expect(style).toMatchObject({
      backgroundColor: undefined,
      textColor: undefined,
      titleColor: undefined,
      adjustments: [],
    });
    expect(style.palette.tableHeaderFill).toBe("accent1");
    expect(style.palette.tableHeaderText).toBe("FFFFFF");
    expect(style.palette.chartColors[0]).toBe("accent1");
    // White on white would not show.
    expect(style.palette.chartColors[2]).not.toBe("accent3");
  });

  it("writes readable text on a background the user set", () => {
    const style = resolveTemplateStyle(DESIGN, { backgroundColor: "#000" });

    expect(style.backgroundColor).toBe("000000");
    expect(style.textColor).toBe("F4F2EA");
    expect(style.titleColor).toBe("F4F2EA");
  });

  it("replaces a text colour that cannot be read and says so", () => {
    const style = resolveTemplateStyle(DESIGN, { textColor: "FEFEFE" });

    expect(style.textColor).toBe("000000");
    expect(style.adjustments).toEqual([
      expect.stringContaining("#FEFEFE cannot be read"),
    ]);
  });
});
