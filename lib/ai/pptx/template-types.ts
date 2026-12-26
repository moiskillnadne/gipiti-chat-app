/**
 * What the worker says about a template, and what it is asked to build on it.
 * The worker is plain JavaScript (`server/modules/document-parser/pptx/`), so
 * these mirror what it reads and writes.
 */

import type { Rect } from "./geometry";

export type PlaceholderInfo = {
  /** `obj` for a content placeholder with no type of its own. */
  type: string;
  idx: number | null;
  /** In inches, inherited from the master when the layout has none. */
  rect: Rect | null;
  fontSize: number;
  isCaps: boolean;
};

export type LayoutColors = {
  background: string;
  /** The theme colours `bg1` and `tx1` as this layout maps them. */
  light: string;
  text: string;
  accents: string[];
};

export type LayoutInfo = {
  part: string;
  type: string;
  name: string;
  placeholders: PlaceholderInfo[];
  colors: LayoutColors;
};

export type TemplateDescription = {
  slide: { w: number; h: number };
  fonts: { major: string; minor: string };
  layouts: LayoutInfo[];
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
