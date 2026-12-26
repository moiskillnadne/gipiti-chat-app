/** The XML of the text boxes and pictures of a slide built on a template. */

import type { Rect } from "./geometry";
import type { Alignment } from "./plan-context";
import type { Slot } from "./template-placeholders";

const EMU_PER_INCH = 914_400;
const MARKUP = /[<>&"']/g;
const ALIGN_CODES: Record<Alignment, string> = {
  left: "l",
  center: "ctr",
  right: "r",
};
const SAME_PLACE = 0.01;
/** 90% of the usual line, where a template's own is tighter. */
const LOOSENED_LINE = 90_000;

const escapeXml = (text: string): string =>
  text.replace(MARKUP, (character) => `&#${character.charCodeAt(0)};`);

const emu = (inches: number): number => Math.round(inches * EMU_PER_INCH);

const transform = ({ x, y, w, h }: Rect): string =>
  `<a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`;

const isSameRect = (a: Rect, b: Rect): boolean =>
  (["x", "y", "w", "h"] as const).every(
    (side) => Math.abs(a[side] - b[side]) < SAME_PLACE
  );

export type TextShape = {
  /** The placeholder the text goes into; a text box of ours without one. */
  slot?: Slot;
  rect: Rect;
  paragraphs: string[];
  isList?: boolean;
  align?: Alignment;
  /** Written only when given: else the template decides. */
  color?: string;
  fontSize?: number;
  /** The template shows the placeholder's text this much smaller. */
  fontScale?: number;
  /** The template sets lines so tight that wrapped ones would touch. */
  isLoosened?: boolean;
  /** For a text box, which inherits nothing: a title, or bold. */
  isTitle?: boolean;
  isBold?: boolean;
};

const runProperties = ({
  slot,
  color,
  fontSize,
  isTitle,
  isBold,
}: TextShape): string => {
  const size = fontSize ? ` sz="${Math.round(fontSize * 100)}"` : "";
  const bold = isBold && !slot ? ' b="1"' : "";
  const fill = color
    ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`
    : "";
  const font = isTitle && !slot ? '<a:latin typeface="+mj-lt"/>' : "";
  return `<a:rPr lang="ru-RU" dirty="0"${size}${bold}>${fill}${font}</a:rPr>`;
};

const runsOf = (text: string, shape: TextShape): string => {
  const run = runProperties(shape);
  return text
    .split("\n")
    .map((line) => `<a:r>${run}<a:t>${escapeXml(line)}</a:t></a:r>`)
    .join("<a:br/>");
};

const paragraph = (text: string, shape: TextShape): string => {
  const align = shape.align ? ` algn="${ALIGN_CODES[shape.align]}"` : "";
  // A marker stays at the left edge while the text moves, so a centred or
  // right-aligned list has none.
  const isUnmarked = shape.isList && shape.align && shape.align !== "left";
  const spacing = shape.isLoosened
    ? `<a:lnSpc><a:spcPct val="${LOOSENED_LINE}"/></a:lnSpc>`
    : "";
  if (isUnmarked) {
    return `<a:p><a:pPr marL="0" indent="0"${align}>${spacing}<a:buNone/></a:pPr>${runsOf(text, shape)}</a:p>`;
  }
  const hasOwnBullet = shape.isList && !shape.slot;
  // A bullet follows the colour of its text, also where it has to be said.
  const bulletColor =
    shape.isList && shape.color
      ? `<a:buClr><a:srgbClr val="${shape.color}"/></a:buClr>`
      : "";
  const properties = hasOwnBullet
    ? `<a:pPr marL="285750" indent="-285750"${align}>${spacing}${bulletColor}<a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>`
    : `<a:pPr${align}>${spacing}${bulletColor}</a:pPr>`;
  return `<a:p>${properties}${runsOf(text, shape)}</a:p>`;
};

const placeholderTag = ({ type, idx }: Slot): string => {
  const typeAttribute = type === "obj" ? "" : ` type="${escapeXml(type)}"`;
  const idxAttribute = idx === null ? "" : ` idx="${idx}"`;
  return `<p:ph${typeAttribute}${idxAttribute}/>`;
};

const placeholderXml = (
  slot: Slot,
  place: string,
  paragraphs: string,
  fontScale = 1
): string => {
  // Said on the slide, so that the text is sure to show as it was fitted.
  const fit =
    fontScale < 1
      ? `<a:bodyPr><a:normAutofit fontScale="${Math.round(fontScale * 100_000)}"/></a:bodyPr>`
      : "<a:bodyPr/>";
  return `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${placeholderTag(slot)}</p:nvPr></p:nvSpPr><p:spPr>${place}</p:spPr><p:txBody>${fit}<a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
};

export const slideNumberXml = (
  slot: Slot,
  number: number,
  color: string | undefined
): string => {
  const fill = color
    ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`
    : "";
  return placeholderXml(
    slot,
    "",
    `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ru-RU">${fill}</a:rPr><a:t>${number}</a:t></a:fld></a:p>`
  );
};

/** A placeholder keeps the template's place unless ours differs from it. */
export const textShapeXml = (shape: TextShape): string => {
  const { slot, rect, paragraphs, isTitle } = shape;
  const body = paragraphs.map((text) => paragraph(text, shape)).join("");
  if (slot) {
    const place = isSameRect(slot.rect, rect) ? "" : transform(rect);
    return placeholderXml(slot, place, body, shape.fontScale);
  }
  const anchor = isTitle ? "b" : "t";
  return `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${transform(rect)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${anchor}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;
};

export const pictureXml = (
  relationId: string,
  rect: Rect,
  altText: string
): string =>
  `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture" descr="${escapeXml(altText)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${relationId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${transform(rect)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
