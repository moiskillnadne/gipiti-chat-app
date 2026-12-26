/**
 * The colours of one slide built on a template. Text takes the template's
 * colours by itself; a colour is written only when the user set one, or a
 * background of their own would leave the template's text unreadable. Tables
 * and charts name the theme's colours, so they follow the template. Pure.
 */

import {
  contrastRatio,
  ensureVisible,
  MIN_GRAPHIC_CONTRAST,
  MIN_TEXT_CONTRAST,
  mixColors,
  readableOn,
} from "./colors";
import { pickTextColor, readColor, type SlideColors } from "./resolve-style";
import type { LayoutColors } from "./template-types";

const MIN_FILL_CONTRAST = 1.15;
const LINE_SHARE = 0.8;

export type TemplateStyle = {
  /** Written only when the user asked for one. */
  backgroundColor?: string;
  titleColor?: string;
  textColor?: string;
  /** For tables and charts: RRGGBB or the name of a theme colour. */
  palette: {
    text: string;
    muted: string;
    line: string;
    tableHeaderFill: string;
    tableHeaderText: string;
    chartColors: string[];
  };
  adjustments: string[];
};

const headerColors = (
  { light, text, accents }: LayoutColors,
  background: string
): { fill: string; text: string } => {
  const [accent] = accents;
  if (contrastRatio(accent, background) < MIN_FILL_CONTRAST) {
    const fill = mixColors(text, background, LINE_SHARE);
    return { fill, text: readableOn(fill) };
  }
  const named = [
    { name: "bg1", color: light },
    { name: "tx1", color: text },
  ].find(({ color }) => contrastRatio(color, accent) >= MIN_TEXT_CONTRAST);
  return { fill: "accent1", text: named?.name ?? readableOn(accent) };
};

export const resolveTemplateStyle = (
  colors: LayoutColors,
  slide: SlideColors
): TemplateStyle => {
  const notes: string[] = [];
  const own = readColor(slide.backgroundColor, "backgroundColor", notes);
  const background = own ?? colors.background;
  const pick = (
    name: string,
    requested: string | undefined,
    fallback: string
  ): string =>
    pickTextColor(name, {
      requested,
      fallback,
      background,
      notes,
    });
  const requestedText = readColor(slide.textColor, "textColor", notes);
  const requestedTitle = readColor(slide.titleColor, "titleColor", notes);
  const textColor =
    requestedText || own
      ? pick("textColor", requestedText, colors.text)
      : undefined;
  const titleColor =
    requestedTitle || own
      ? pick("titleColor", requestedTitle, textColor ?? colors.text)
      : undefined;
  const readable = textColor ?? colors.text;
  const header = headerColors(colors, background);
  return {
    backgroundColor: own,
    titleColor,
    textColor,
    palette: {
      text: textColor ?? "tx1",
      muted: textColor ?? "tx1",
      line: mixColors(readable, background, LINE_SHARE),
      tableHeaderFill: header.fill,
      tableHeaderText: header.text,
      chartColors: colors.accents.map((accent, index) =>
        contrastRatio(accent, background) >= MIN_GRAPHIC_CONTRAST
          ? `accent${index + 1}`
          : ensureVisible(accent, background)
      ),
    },
    adjustments: notes,
  };
};
