/** Keeping what we place on the slide and clear of its title. Pure. */

import type { Rect } from "./geometry";

export type SlideSize = { w: number; h: number };

/** Nothing of ours comes closer to an edge than this, in inches. */
export const SLIDE_MARGIN = 0.2;
const TITLE_GAP = 0.1;
/** Boxes that merely touch do not overlap. */
const TOLERANCE = 0.15;

export const clipToSlide = (rect: Rect, slide: SlideSize): Rect => {
  const margin = Math.min(SLIDE_MARGIN, slide.w / 20, slide.h / 20);
  const x = Math.min(Math.max(rect.x, margin), slide.w - margin - 0.5);
  const y = Math.min(Math.max(rect.y, margin), slide.h - margin - 0.3);
  const right = Math.min(rect.x + rect.w, slide.w - margin);
  const bottom = Math.min(rect.y + rect.h, slide.h - margin);
  return {
    x,
    y,
    w: Math.max(0.5, right - x),
    h: Math.max(0.3, bottom - y),
  };
};

export const area = ({ w, h }: Rect | SlideSize): number => w * h;

/** How much of a rectangle lies on the slide, from 0 to 1. */
export const shareOnSlide = (rect: Rect, slide: SlideSize): number => {
  const across = Math.min(slide.w, rect.x + rect.w) - Math.max(0, rect.x);
  const down = Math.min(slide.h, rect.y + rect.h) - Math.max(0, rect.y);
  return (Math.max(0, across) * Math.max(0, down)) / area(rect);
};

export const isOverlapping = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > TOLERANCE &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > TOLERANCE;

/**
 * The largest part of `rect` beside `taken`: under it, over it, or to a side.
 * The whole of it when they are apart.
 */
export const cutAway = (rect: Rect, taken: Rect): Rect => {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  const isApart =
    taken.x >= right ||
    taken.x + taken.w <= rect.x ||
    taken.y >= bottom ||
    taken.y + taken.h <= rect.y;
  if (isApart) {
    return rect;
  }
  const below = taken.y + taken.h + TITLE_GAP;
  const after = taken.x + taken.w + TITLE_GAP;
  const parts: Rect[] = [
    { ...rect, y: below, h: bottom - below },
    { ...rect, h: taken.y - TITLE_GAP - rect.y },
    { ...rect, x: after, w: right - after },
    { ...rect, w: taken.x - TITLE_GAP - rect.x },
  ].filter(({ w, h }) => w > 0 && h > 0);
  return parts.reduce((best, part) => (area(part) > area(best) ? part : best), {
    ...rect,
    h: 0,
  });
};

/** Enough room for a list, a table or a chart. */
export const isRoomy = (rect: Rect, slide: SlideSize): boolean =>
  rect.w >= slide.w * 0.4 && rect.h >= slide.h * 0.3;
