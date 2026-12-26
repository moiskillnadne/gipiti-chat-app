/**
 * What the worker says about a template, and what it is asked to build on it.
 * The worker is plain JavaScript (`server/modules/document-parser/pptx/`), so
 * these mirror what it reads and writes.
 */

import type { Rect } from "./geometry";

/** `a:lnSpc` and the like: a share of a line, or points. */
export type SpacingValue = { share?: number; points?: number };

export type PlaceholderInfo = {
  /** `obj` for a content placeholder with no type of its own. */
  type: string;
  idx: number | null;
  /** In inches, inherited from the master when the layout has none. */
  rect: Rect | null;
  fontSize: number;
  isCaps: boolean;
  /** The colour the template gives its text. */
  color: string;
  lineSpacing?: SpacingValue;
  spaceBefore?: SpacingValue;
  spaceAfter?: SpacingValue;
  /** The size of a list's marker, as a share of the text's. */
  bulletScale?: number;
  /** Left margin of a paragraph, in inches. */
  indent?: number;
  /** Inner margins, both sides together, in inches. */
  inset: { w: number; h: number };
  /** The text shows this much smaller than its size. */
  fontScale: number;
  isVertical: boolean;
};

export type LayoutColors = {
  /** Null when a picture or something else of no one colour lies behind. */
  background: string | null;
  /** The theme colours `bg1` and `tx1` as this layout maps them. */
  light: string;
  text: string;
  /** The master's colour of body text. */
  body: string;
  accents: string[];
};

export type LayoutInfo = {
  part: string;
  type: string;
  name: string;
  /** How many of the template's own slides are on it. */
  uses: number;
  placeholders: PlaceholderInfo[];
  colors: LayoutColors;
};

export type TemplateDescription = {
  slide: { w: number; h: number };
  fonts: { major: string; minor: string };
  layouts: LayoutInfo[];
  /** The master is bare and the design was put on the slides themselves. */
  isDesignOnSlides: boolean;
};

export type AssemblyImage = {
  /** The relationship id the slide's XML refers to. */
  id: string;
  extension: "png" | "jpeg";
  data: Uint8Array;
};

export type AssemblySlide = {
  layout: string;
  /** `p:sp` and `p:pic` elements. */
  shapes: string;
  backgroundColor?: string;
  images: AssemblyImage[];
  /** The slide of the generated file that has this one's table or chart. */
  frameSlide?: number;
  notes?: string;
};

export type AssemblyJob = {
  template: Uint8Array;
  /** Our own file: tables, charts and a notes master. */
  generated: Uint8Array;
  title: string;
  slides: AssemblySlide[];
};
