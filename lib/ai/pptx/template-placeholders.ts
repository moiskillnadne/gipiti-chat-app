/** Telling the placeholders of a layout apart. Pure. */

import type { Rect } from "./geometry";
import {
  area,
  clipToSlide,
  isOverlapping,
  isRoomy,
  type SlideSize,
  shareOnSlide,
} from "./template-rects";
import type { LayoutInfo, PlaceholderInfo } from "./template-types";

/** A placeholder our content goes into. */
export type Slot = PlaceholderInfo & { rect: Rect };

export type ColumnSlots = {
  bodies: [Slot, Slot];
  headings?: [Slot, Slot];
  /** Where the two columns are: the bodies, with their headings if unused. */
  areas: [Rect, Rect];
};

const TITLE_TYPES = new Set(["title", "ctrTitle"]);
/** Where text, a table or a chart may go. Never a picture placeholder. */
const CONTENT_TYPES = new Set(["obj", "body"]);
/** A field smaller than this share of the slide is a line, not the content. */
const LARGE_SHARE = 0.2;
const COLUMN_SHARE = 0.08;
const SAME_ROW_TOLERANCE = 0.5;
/** A field reaching further off the slide than this was not made for text. */
const MIN_ON_SLIDE = 0.9;
const SUBTITLE_SHARE = 0.6;

const hasRect = (placeholder: PlaceholderInfo): placeholder is Slot =>
  placeholder.rect !== null;

const slotsOf = (layout: LayoutInfo, types: ReadonlySet<string>): Slot[] =>
  layout.placeholders.filter((item) => types.has(item.type)).filter(hasRect);

export const titleSlot = (layout: LayoutInfo): Slot | undefined =>
  slotsOf(layout, TITLE_TYPES)[0];

export const contentSlots = (layout: LayoutInfo): Slot[] =>
  slotsOf(layout, CONTENT_TYPES);

export const numberSlot = (layout: LayoutInfo): Slot | undefined =>
  slotsOf(layout, new Set(["sldNum"]))[0];

export const hasPicture = (layout: LayoutInfo): boolean =>
  layout.placeholders.some(({ type }) => type === "pic");

export const isVertical = (layout: LayoutInfo): boolean =>
  layout.type.startsWith("vert") ||
  layout.placeholders.some(
    (item) =>
      item.isVertical &&
      (TITLE_TYPES.has(item.type) || CONTENT_TYPES.has(item.type))
  );

const isUsable = (slot: Slot, title: Slot, slide: SlideSize): boolean =>
  shareOnSlide(slot.rect, slide) >= MIN_ON_SLIDE &&
  !isOverlapping(clipToSlide(slot.rect, slide), clipToSlide(title.rect, slide));

/** The content fields that are large, whether or not they can be used. */
export const largeContent = (layout: LayoutInfo, slide: SlideSize): Slot[] =>
  contentSlots(layout).filter(
    (slot) => area(slot.rect) >= area(slide) * LARGE_SHARE
  );

/** The one large place for content, clear of the title and on the slide. */
export const singleBody = (
  layout: LayoutInfo,
  slide: SlideSize
): Slot | undefined => {
  const title = titleSlot(layout);
  const large = largeContent(layout, slide);
  const [body] = large;
  return title &&
    large.length === 1 &&
    isUsable(body, title, slide) &&
    isRoomy(clipToSlide(body.rect, slide), slide)
    ? body
    : undefined;
};

const isBeside = (left: Slot, right: Slot): boolean =>
  left.rect.x + left.rect.w <= right.rect.x + SAME_ROW_TOLERANCE &&
  Math.abs(left.rect.y - right.rect.y) <= SAME_ROW_TOLERANCE;

const pairOf = (slots: Slot[]): [Slot, Slot] | undefined => {
  if (slots.length !== 2) {
    return;
  }
  const [left, right] = [...slots].sort((a, b) => a.rect.x - b.rect.x);
  return isBeside(left, right) ? [left, right] : undefined;
};

/** Two places side by side, with a heading over each when there is one. */
export const columnSlots = (
  layout: LayoutInfo,
  slide: SlideSize
): ColumnSlots | undefined => {
  const title = titleSlot(layout);
  if (!title) {
    return;
  }
  const slots = contentSlots(layout).filter((slot) =>
    isUsable(slot, title, slide)
  );
  const large = slots.filter(
    (slot) => area(slot.rect) >= area(slide) * COLUMN_SHARE
  );
  const bodies = pairOf(large);
  if (!bodies) {
    return;
  }
  const top = Math.min(bodies[0].rect.y, bodies[1].rect.y);
  const headings = pairOf(
    slots.filter(
      (slot) =>
        !large.includes(slot) &&
        slot.rect.y + slot.rect.h <= top + SAME_ROW_TOLERANCE &&
        bodies.some((body) => Math.abs(body.rect.x - slot.rect.x) < 1)
    )
  );
  return {
    bodies,
    headings,
    areas: [bodies[0].rect, bodies[1].rect],
  };
};

/** Columns without headings take the headings' room as well. */
export const joinHeadings = (columns: ColumnSlots): ColumnSlots => {
  const { bodies, headings } = columns;
  if (!headings) {
    return columns;
  }
  const joined = (column: 0 | 1): Rect => {
    const { rect } = bodies[column];
    const { y } = headings[column].rect;
    return { ...rect, y, h: rect.y + rect.h - y };
  };
  return { bodies, areas: [joined(0), joined(1)] };
};

/** How far apart two boxes are up and down; 0 when they overlap so. */
const gapBetween = (a: Rect, b: Rect): number =>
  Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));

/**
 * The field of a cover's subtitle: of the larger ones, the nearest to the
 * title. A date or an author line is smaller or further off.
 */
export const subtitleSlot = (layout: LayoutInfo): Slot | undefined => {
  const title = titleSlot(layout);
  const [own] = slotsOf(layout, new Set(["subTitle"]));
  if (own || !title) {
    return own;
  }
  const slots = contentSlots(layout).filter(
    (slot) => !isOverlapping(slot.rect, title.rect)
  );
  const largest = Math.max(0, ...slots.map((slot) => area(slot.rect)));
  return slots
    .filter((slot) => area(slot.rect) >= largest * SUBTITLE_SHARE)
    .sort(
      (a, b) => gapBetween(a.rect, title.rect) - gapBetween(b.rect, title.rect)
    )[0];
};
