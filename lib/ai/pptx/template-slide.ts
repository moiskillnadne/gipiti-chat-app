/** One planned page as a slide of the template. */

import type { DocumentImageMap } from "../document-images";
import { contain } from "./draw-blocks";
import { countWrappedLines } from "./fit-text";
import type { ListBlock, SlidePage, TextBlock } from "./plan-context";
import type { TemplateDesign } from "./template-layouts";
import type { Slot } from "./template-placeholders";
import {
  pictureXml,
  slideNumberXml,
  type TextShape,
  textShapeXml,
} from "./template-shapes";
import type { TemplateStyle } from "./template-style";
import type { AssemblySlide } from "./template-types";

const IMAGE_ID = "img1";

type SlideInput = {
  page: SlidePage;
  design: TemplateDesign;
  style: TemplateStyle;
  images: DocumentImageMap;
};

/** The size is written only when it is not the placeholder's own. */
const sizeFor = (fontSize: number, slot: Slot | undefined) =>
  slot?.fontSize === fontSize ? undefined : fontSize;

const TIGHT_SHARE = 0.9;

/**
 * True for a title or list of ours that takes several lines in a placeholder
 * whose lines are set so tight that capitals touch.
 */
const isTight = (
  texts: string[],
  { slot, width, fontSize }: { slot?: Slot; width: number; fontSize: number },
  { widthFactor }: TemplateDesign
): boolean => {
  const share = slot?.lineSpacing?.share;
  if (!(slot && share !== undefined && share < TIGHT_SHARE)) {
    return false;
  }
  const room = (width - slot.inset.w) / (widthFactor * slot.fontScale);
  const lines = texts.reduce(
    (total, text) => total + countWrappedLines(text, room, fontSize),
    0
  );
  return lines > 1;
};

/** 0 for the left column, 1 for the right one. */
const columnOf = (
  { rect }: TextBlock | ListBlock,
  { geometry }: TemplateDesign
): number =>
  rect.x + rect.w / 2 < geometry.body.x + geometry.body.w / 2 ? 0 : 1;

const toTitle = ({ page, design, style }: SlideInput): TextShape => {
  const { title } = design;
  return {
    slot: title,
    rect: page.title.rect,
    paragraphs: [page.title.text],
    fontSize: sizeFor(page.title.fontSize, title),
    color: title ? style.titleColor : style.boxTitleColor,
    fontScale: title?.fontScale,
    isLoosened: isTight(
      [design.isTitleCaps ? page.title.text.toUpperCase() : page.title.text],
      {
        slot: title,
        width: page.title.rect.w,
        fontSize: page.title.fontSize,
      },
      design
    ),
    align: page.align,
    isTitle: true,
    isBold: true,
  };
};

const toTexts = ({ page, design, style }: SlideInput): TextShape[] =>
  page.texts.map((block) => {
    const slot = {
      subtitle: design.subtitle,
      "column title": design.columns?.headings?.[columnOf(block, design)],
      caption: undefined,
    }[block.role];
    return {
      slot,
      rect: block.rect,
      paragraphs: [block.text],
      fontSize: sizeFor(block.fontSize, slot),
      color: slot ? style.textColor : style.boxTextColor,
      fontScale: slot?.fontScale,
      align: page.align,
      isBold: block.role === "column title",
    };
  });

const toLists = ({ page, design, style }: SlideInput): TextShape[] =>
  page.lists.map((list) => {
    const slot = design.columns
      ? design.columns.bodies[columnOf(list, design)]
      : design.body;
    return {
      slot,
      rect: list.rect,
      paragraphs: list.items,
      isList: true,
      isLoosened: isTight(
        list.items,
        {
          slot,
          width: list.rect.w - (design.metrics.body.indent ?? 0),
          fontSize: list.fontSize,
        },
        design
      ),
      fontSize: sizeFor(list.fontSize, slot),
      color: slot ? style.textColor : style.boxTextColor,
      fontScale: slot?.fontScale,
      align: page.align,
    };
  });

export const toAssemblySlide = (
  input: SlideInput,
  { number, hasFrame }: { number: number; hasFrame: boolean }
): AssemblySlide => {
  const { page, design, style, images } = input;
  const shapes = [toTitle(input), ...toTexts(input), ...toLists(input)].map(
    textShapeXml
  );
  if (design.number) {
    shapes.push(slideNumberXml(design.number, number, style.textColor));
  }
  const image = page.image ? images.get(page.image.url) : undefined;
  if (page.image && image) {
    shapes.push(
      pictureXml(IMAGE_ID, contain(image, page.image.rect), page.image.altText)
    );
  }
  return {
    layout: design.layout.part,
    shapes: shapes.join(""),
    backgroundColor: style.backgroundColor,
    images: image
      ? [{ id: IMAGE_ID, extension: image.format, data: image.data }]
      : [],
    frameSlide: hasFrame ? number : undefined,
    notes: page.notes,
  };
};
