/** Telling the placeholders of a layout apart. Pure. */

import type { Rect } from "./geometry";
import type { LayoutInfo, PlaceholderInfo } from "./template-types";

/** A placeholder our content goes into. */
export type Slot = {
  type: string;
  idx: number | null;
  rect: Rect;
  fontSize: number;
  isCaps: boolean;
};

export type ColumnSlots = {
  bodies: [Slot, Slot];
  headings?: [Slot, Slot];
};

const TITLE_TYPES = new Set(["title", "ctrTitle"]);
const CONTENT_TYPES = new Set(["obj", "body", "tbl", "chart", "pic"]);
/** A content placeholder smaller than this share of the slide holds a note. */
const MIN_CONTENT_SHARE = 0.2;
const SAME_ROW_TOLERANCE = 0.5;

const hasRect = (placeholder: PlaceholderInfo): placeholder is Slot =>
  placeholder.rect !== null;

const slotsOf = (layout: LayoutInfo, types: ReadonlySet<string>): Slot[] =>
  layout.placeholders.filter((item) => types.has(item.type)).filter(hasRect);

export const titleSlot = (layout: LayoutInfo): Slot | undefined =>
  slotsOf(layout, TITLE_TYPES)[0];

export const subtitleSlot = (layout: LayoutInfo): Slot | undefined =>
  slotsOf(layout, new Set(["subTitle"]))[0] ??
  slotsOf(layout, new Set(["body"]))[0];

export const contentSlots = (layout: LayoutInfo): Slot[] =>
  slotsOf(layout, CONTENT_TYPES);

const area = ({ rect }: Slot): number => rect.w * rect.h;

/** The one large place for content, if the layout has one. */
export const largeContentSlot = (
  layout: LayoutInfo,
  slide: { w: number; h: number }
): Slot | undefined => {
  const largest = contentSlots(layout).sort((a, b) => area(b) - area(a))[0];
  return largest && area(largest) >= slide.w * slide.h * MIN_CONTENT_SHARE
    ? largest
    : undefined;
};

const isBeside = (left: Slot, right: Slot): boolean =>
  left.rect.x + left.rect.w <= right.rect.x + SAME_ROW_TOLERANCE &&
  Math.abs(left.rect.y - right.rect.y) <= SAME_ROW_TOLERANCE;

const leftToRight = (a: Slot, b: Slot): number => a.rect.x - b.rect.x;

/** Two places side by side. */
const twoBodies = (slots: Slot[]): ColumnSlots | undefined => {
  if (slots.length !== 2) {
    return;
  }
  const [left, right] = [...slots].sort(leftToRight);
  return isBeside(left, right) ? { bodies: [left, right] } : undefined;
};

/** Two places side by side with a heading over each. */
const headedBodies = (slots: Slot[]): ColumnSlots | undefined => {
  if (slots.length !== 4) {
    return;
  }
  const byHeight = [...slots].sort((a, b) => a.rect.y - b.rect.y);
  const headings = twoBodies(byHeight.slice(0, 2));
  const bodies = twoBodies(byHeight.slice(2));
  return headings && bodies
    ? { bodies: bodies.bodies, headings: headings.bodies }
    : undefined;
};

export const columnSlots = (layout: LayoutInfo): ColumnSlots | undefined => {
  const slots = contentSlots(layout);
  return headedBodies(slots) ?? twoBodies(slots);
};

/** A heading and its body as one place, for columns without headings. */
export const joinHeadings = ({ bodies, headings }: ColumnSlots): ColumnSlots =>
  headings
    ? {
        bodies: [0, 1].map((column) => {
          const body = bodies[column];
          const { y } = headings[column].rect;
          return {
            ...body,
            rect: { ...body.rect, y, h: body.rect.y + body.rect.h - y },
          };
        }) as [Slot, Slot],
      }
    : { bodies };
