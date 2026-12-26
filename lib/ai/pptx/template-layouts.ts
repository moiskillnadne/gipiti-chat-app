/**
 * The design of one kind of slide on a template: its layout and placeholders,
 * where the blocks go and how large and how tall their text is. Pure.
 */

import type { DeckSlide } from "./deck-schema";
import { DEFAULT_SPACING, type Spacing } from "./fit-text";
import { DEFAULT_GEOMETRY, type Geometry, type Rect } from "./geometry";
import {
  DEFAULT_METRICS,
  DEFAULT_RANGES,
  type FontRanges,
  type PageDesign,
  type TextMetrics,
} from "./plan-context";
import {
  type Choice,
  chooseLayout,
  type Kind,
  toKind,
} from "./template-choice";
import { templateWidthFactor } from "./template-fonts";
import { numberSlot, type Slot } from "./template-placeholders";
import { clipToSlide, cutAway, type SlideSize } from "./template-rects";
import type { SpacingValue, TemplateDescription } from "./template-types";

export type TemplateDesign = PageDesign &
  Choice & {
    /** The slide number, on content slides of a template that has it. */
    number?: Slot;
  };

const MIN_FONT = 8;
const MAX_FONT = 96;
const GAP = 0.2;
const MIN_SUBTITLE_ROOM = 0.6;
/** The usual line height, in font sizes. */
const MARKER_LINE = 1.2;
/** A subtitle stays under the title while this much of its height fits. */
const ENOUGH_SHARE = 0.6;

const scaleRect = ({ x, y, w, h }: Rect, slide: SlideSize): Rect => {
  const across = slide.w / DEFAULT_GEOMETRY.slide.w;
  const down = slide.h / DEFAULT_GEOMETRY.slide.h;
  return { x: x * across, y: y * down, w: w * across, h: h * down };
};

/** Our sizes suit a 13.33 x 7.5 slide; a smaller one takes smaller text. */
const scaleRanges = (slide: SlideSize): FontRanges => {
  // By area: a 4:3 slide is as tall as a wide one and takes nearly its sizes.
  const { w, h } = DEFAULT_GEOMETRY.slide;
  const factor = Math.min(
    1.2,
    Math.max(0.6, Math.sqrt((slide.w * slide.h) / (w * h)))
  );
  const scale = (size: number): number =>
    Math.max(10, Math.round((size * factor) / 2) * 2);
  return Object.fromEntries(
    Object.entries(DEFAULT_RANGES).map(([name, { max, min }]) => [
      name,
      { max: scale(max), min: scale(min) },
    ])
  ) as FontRanges;
};

/** The placeholder's own size, made smaller only when the text must be. */
const toRange = (
  slot: Slot | undefined,
  fallback: FontRanges["body"]
): FontRanges["body"] => {
  if (!slot) {
    return fallback;
  }
  const max = Math.min(MAX_FONT, Math.max(MIN_FONT, slot.fontSize));
  return { max, min: Math.min(fallback.min, max) };
};

const toSpacing = ({
  lineSpacing,
  spaceBefore,
  spaceAfter,
  bulletScale = 1,
}: Slot): Spacing => {
  const sum = (side: keyof SpacingValue): number =>
    (spaceBefore?.[side] ?? 0) + (spaceAfter?.[side] ?? 0);
  return {
    // Tighter lines are not counted on: fonts differ in how tall they are.
    line: Math.max(1, lineSpacing?.share ?? DEFAULT_SPACING.line),
    linePoints: lineSpacing?.points,
    // A large marker makes the first line of each item that much taller.
    share: sum("share") + Math.max(0, bulletScale - 1) * MARKER_LINE,
    points: sum("points"),
  };
};

/** What fits a placeholder depends on how the template sets its text. */
const toMetrics = (slot: Slot | undefined): TextMetrics =>
  slot
    ? {
        inset: slot.inset,
        indent: slot.indent ?? DEFAULT_METRICS.indent,
        fontScale: slot.fontScale,
        spacing: toSpacing(slot),
      }
    : DEFAULT_METRICS;

/** Under the title, over it or beside it, clear of the slide number. */
const toBodyArea = (
  title: Rect,
  { number }: Pick<TemplateDesign, "number">,
  slide: SlideSize
): Rect => {
  const frame = scaleRect({ ...DEFAULT_GEOMETRY.body, y: 0.4, h: 6.7 }, slide);
  const free = cutAway(frame, title);
  return number && number.rect.y > slide.h / 2
    ? cutAway(free, { ...number.rect, x: 0, w: slide.w })
    : free;
};

const toCoverRects = (
  { title, subtitle }: Choice,
  slide: SlideSize
): Pick<Geometry, "coverTitle" | "subtitle"> => {
  const coverTitle = title
    ? clipToSlide(title.rect, slide)
    : scaleRect(DEFAULT_GEOMETRY.coverTitle, slide);
  if (subtitle) {
    const rect = clipToSlide(subtitle.rect, slide);
    return { coverTitle, subtitle: cutAway(rect, coverTitle) };
  }
  // Under the title, or over it when the title sits at the bottom.
  const wanted = scaleRect(DEFAULT_GEOMETRY.subtitle, slide).h;
  const below = coverTitle.y + coverTitle.h + GAP;
  const roomBelow = slide.h - GAP - below;
  const isUnder = roomBelow >= wanted * ENOUGH_SHARE;
  const room = isUnder ? roomBelow : coverTitle.y - 2 * GAP;
  const h = Math.max(MIN_SUBTITLE_ROOM, Math.min(wanted, room));
  const y = isUnder ? below : Math.max(GAP, coverTitle.y - GAP - h);
  return { coverTitle, subtitle: { ...coverTitle, y, h } };
};

const toGeometry = (
  choice: Choice & Pick<TemplateDesign, "number">,
  slide: SlideSize
): Geometry => {
  const { title, body, columns, area } = choice;
  const size = { w: slide.w, h: slide.h };
  const titleRect = title
    ? clipToSlide(title.rect, size)
    : scaleRect(DEFAULT_GEOMETRY.title, size);
  const clear = (rect: Rect): Rect =>
    cutAway(clipToSlide(rect, size), titleRect);
  const shared = {
    slide: size,
    title: titleRect,
    ...toCoverRects(choice, size),
  };
  if (columns) {
    const [left, right] = columns.areas.map(clear);
    const headings = columns.headings
      ? (columns.headings.map(({ rect }) => clear(rect)) as [Rect, Rect])
      : undefined;
    const top = Math.min(left.y, headings?.[0].y ?? left.y);
    return {
      ...shared,
      body: {
        x: left.x,
        y: top,
        w: right.x + right.w - left.x,
        h: Math.max(left.y + left.h, right.y + right.h) - top,
      },
      columns: [left, right],
      ...(headings ? { columnTitles: headings } : {}),
    };
  }
  return {
    ...shared,
    body:
      body || area
        ? clear(body?.rect ?? (area as Rect))
        : toBodyArea(titleRect, choice, size),
  };
};

const toDesign = (
  description: TemplateDescription,
  choice: Choice,
  kind: Kind
): TemplateDesign => {
  const defaults = scaleRanges(description.slide);
  const { title, subtitle, body, columns } = choice;
  const isCover = kind === "title" || kind === "section";
  const number = isCover ? undefined : numberSlot(choice.layout);
  const bodySlot = columns?.bodies[0] ?? body;
  const titleOfContent = isCover ? undefined : title;
  const titleOfCover = isCover ? title : undefined;
  return {
    ...choice,
    number,
    geometry: toGeometry({ ...choice, number }, description.slide),
    ranges: {
      title: toRange(titleOfContent, defaults.title),
      coverTitle: toRange(titleOfCover, defaults.coverTitle),
      subtitle: toRange(subtitle, defaults.subtitle),
      body: toRange(bodySlot, defaults.body),
      columnTitle: toRange(columns?.headings?.[0], defaults.columnTitle),
      caption: defaults.caption,
    },
    metrics: {
      title: toMetrics(titleOfContent),
      coverTitle: toMetrics(titleOfCover),
      subtitle: toMetrics(subtitle),
      body: toMetrics(bodySlot),
      columnTitle: toMetrics(columns?.headings?.[0]),
      caption: DEFAULT_METRICS,
    },
    widthFactor: Math.max(
      templateWidthFactor(description.fonts.major),
      templateWidthFactor(description.fonts.minor)
    ),
    isTitleCaps: title?.isCaps ?? false,
  };
};

/** Chooses once per kind of slide; the description must have a layout. */
export const createTemplateDesigner = (
  description: TemplateDescription
): ((slide: DeckSlide) => TemplateDesign) => {
  const designs = new Map<Kind, TemplateDesign>();
  return (slide) => {
    const kind = toKind(slide);
    const design =
      designs.get(kind) ??
      toDesign(description, chooseLayout(description, kind), kind);
    designs.set(kind, design);
    return design;
  };
};
