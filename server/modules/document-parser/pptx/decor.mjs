// What is drawn behind the text: it decides whether text can be read, and
// whether a template keeps its design in its master at all.

import { backgroundOf, colorOf } from "./colors.mjs";
import { rectOf } from "./placeholders.mjs";
import { attribute, childrenOf, findPath } from "./xml.mjs";

/** A shape over this share of the slide is its background. */
const COVERING_SHARE = 0.9;

/** Shapes that show on every slide: not placeholders, which only hold text. */
const drawnShapes = (root) =>
  childrenOf(
    findPath(root, "p:cSld", "p:spTree"),
    "p:sp",
    "p:pic",
    "p:grpSp",
    "p:cxnSp",
    "p:graphicFrame"
  ).filter(
    (shape) =>
      !childrenOf(shape).some((child) => findPath(child, "p:nvPr", "p:ph"))
  );

/** The area of a shape that lies on the slide, as a share of the slide. */
const shareOf = (shape, slide) => {
  const rect = rectOf(shape);
  if (!rect) {
    return 0;
  }
  const across = Math.min(slide.w, rect.x + rect.w) - Math.max(0, rect.x);
  const down = Math.min(slide.h, rect.y + rect.h) - Math.max(0, rect.y);
  return (Math.max(0, across) * Math.max(0, down)) / (slide.w * slide.h);
};

const coverOf = (root, slide, context) => {
  const covering = drawnShapes(root).filter(
    (shape) => shareOf(shape, slide) >= COVERING_SHARE
  );
  const top = covering.at(-1);
  if (!top) {
    return;
  }
  const fill = findPath(top, "p:spPr", "a:solidFill");
  // A picture or a gradient: its colour cannot be told.
  return { color: fill ? colorOf(fill, context) : undefined };
};

/**
 * The background of a layout: its own or the master's, with whatever covers
 * it. `color` is null when it is a picture or cannot be told.
 */
export const backgroundBehind = (layout, master, slide, context) => {
  const showsMaster = attribute(layout, "showMasterSp") !== "0";
  const cover =
    coverOf(layout, slide, context) ??
    (showsMaster ? coverOf(master, slide, context) : undefined);
  const background = cover ??
    backgroundOf(layout, context) ??
    backgroundOf(master, context) ?? { color: context.backgroundColor };
  return background.color ?? null;
};

const hasOwnDesign = (root) =>
  drawnShapes(root).length > 0 ||
  Boolean(findPath(root, "p:cSld", "p:bg", "p:bgPr"));

/**
 * True when the master and its layouts are bare and the slides are not: the
 * design was put on the slides themselves, where a template cannot keep it.
 */
export const isDesignOnSlides = (
  master,
  layouts,
  slides,
  { isPlain, rootOf }
) =>
  isPlain &&
  !layouts.some(hasOwnDesign) &&
  drawnShapes(master).length === 0 &&
  slides.some((slide) => hasOwnDesign(rootOf(slide)));
