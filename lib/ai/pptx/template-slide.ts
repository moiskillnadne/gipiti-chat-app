/** One planned page as a slide of the template. */

import type { DocumentImageMap } from "../document-images";
import { contain } from "./draw-blocks";
import type { ListBlock, SlidePage, TextBlock } from "./plan-pages";
import type { TemplateDesign } from "./template-layouts";
import type { Slot } from "./template-placeholders";
import { pictureXml, type TextShape, textShapeXml } from "./template-shapes";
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
    color: style.titleColor,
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
      color: style.textColor,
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
      fontSize: sizeFor(list.fontSize, slot),
      color: style.textColor,
      align: page.align,
    };
  });

export const toAssemblySlide = (
  input: SlideInput,
  frameSlide: number | undefined
): AssemblySlide => {
  const { page, design, style, images } = input;
  const shapes = [toTitle(input), ...toTexts(input), ...toLists(input)].map(
    textShapeXml
  );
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
    frameSlide,
    notes: page.notes,
  };
};
