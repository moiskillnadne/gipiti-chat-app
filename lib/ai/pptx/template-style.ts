/**
 * The colours of one slide built on a template. Text in a placeholder takes the
 * template's colours by itself; a colour is written there only when the user
 * set one, or a background of their own would leave that text unreadable. Our
 * own boxes, tables and charts are always given a colour that can be read on
 * what lies behind them. Pure.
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
import type { TemplateDesign } from "./template-layouts";
import type { LayoutColors } from "./template-types";

const MIN_FILL_CONTRAST = 1.15;
const LINE_SHARE = 0.8;
const BEHIND_LIGHT_TEXT = "1F1F1F";
const BEHIND_DARK_TEXT = "FFFFFF";

export type TemplateStyle = {
  /** Written only when the user asked for one. */
  backgroundColor?: string;
  /** For the placeholders; undefined leaves the template's. */
  titleColor?: string;
  textColor?: string;
  /** For our own text boxes, which inherit nothing. */
  boxTitleColor: string;
  boxTextColor: string;
  /** For tables and charts: RRGGBB or the name of a theme colour. */
  palette: {
    text: string;
    muted: string;
    line: string;
    tableHeaderFill: string;
    tableHeaderText: string;
    chartColors: string[];
  };
  /** Every text of the slide can be read on its background. */
  isReadable: boolean;
  adjustments: string[];
};

/** As light as text made for a dark background, not merely a bright hue. */
const LIGHT_TEXT_CONTRAST = 8;

/**
 * The colour behind the text. Behind a picture it cannot be told, so the
 * title is the hint: light text was made for a dark picture.
 */
const backgroundOf = (colors: LayoutColors, titleColor: string): string => {
  if (colors.background) {
    return colors.background;
  }
  return contrastRatio(titleColor, "000000") >= LIGHT_TEXT_CONTRAST
    ? BEHIND_LIGHT_TEXT
    : BEHIND_DARK_TEXT;
};

const headerColors = (
  { light, text, accents }: LayoutColors,
  background: string
): { fill: string; text: string } => {
  const [accent] = accents;
  const isSeen = contrastRatio(accent, background) >= MIN_FILL_CONTRAST;
  const fill = isSeen ? accent : mixColors(text, background, LINE_SHARE);
  // Written out: some viewers ignore a layout's own colour map.
  const own = [light, text].find(
    (color) => contrastRatio(color, fill) >= MIN_TEXT_CONTRAST
  );
  return {
    fill: isSeen ? "accent1" : fill,
    text: own ?? readableOn(fill),
  };
};

export const resolveTemplateStyle = (
  design: TemplateDesign,
  slide: SlideColors
): TemplateStyle => {
  const notes: string[] = [];
  const { colors } = design.layout;
  const placeholderTitle = design.title?.color ?? colors.body;
  const placeholderText =
    (design.columns?.bodies[0] ?? design.body ?? design.subtitle)?.color ??
    colors.body;
  const own = readColor(slide.backgroundColor, "backgroundColor", notes);
  const background = own ?? backgroundOf(colors, placeholderTitle);
  const pick = (
    name: string,
    requested: string | undefined,
    fallback: string
  ): string => pickTextColor(name, { requested, fallback, background, notes });
  const requestedText = readColor(slide.textColor, "textColor", notes);
  const requestedTitle = readColor(slide.titleColor, "titleColor", notes);
  const ink = pick("textColor", requestedText, placeholderText);
  const titleInk = pick(
    "titleColor",
    requestedTitle,
    requestedText ? ink : placeholderTitle
  );
  const textColor = requestedText || own ? ink : undefined;
  const titleColor = requestedTitle || own ? titleInk : undefined;
  const isPlaceholderReadable = (color: string): boolean =>
    contrastRatio(color, background) >= MIN_TEXT_CONTRAST;
  const header = headerColors(colors, background);
  return {
    backgroundColor: own,
    titleColor,
    textColor,
    boxTitleColor: titleInk,
    boxTextColor: ink,
    palette: {
      text: ink,
      muted: ink,
      line: mixColors(ink, background, LINE_SHARE),
      tableHeaderFill: header.fill,
      tableHeaderText: header.text,
      chartColors: colors.accents.map((accent, index) =>
        contrastRatio(accent, background) >= MIN_GRAPHIC_CONTRAST
          ? `accent${index + 1}`
          : ensureVisible(accent, background)
      ),
    },
    isReadable:
      (own !== undefined || colors.background !== null) &&
      isPlaceholderReadable(titleColor ?? placeholderTitle) &&
      isPlaceholderReadable(textColor ?? placeholderText),
    adjustments: notes,
  };
};
