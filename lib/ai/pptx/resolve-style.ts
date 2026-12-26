/**
 * The colours of one slide: the theme, changed by the deck's colours and then
 * by the slide's own. Title and body text can always be read on the slide's
 * background; a colour that cannot is replaced and noted.
 */

import { quoteValue } from "./adjustments";
import {
  contrastRatio,
  deriveChartColors,
  ensureVisible,
  MIN_TEXT_CONTRAST,
  mixColors,
  parseHexColor,
  readableOn,
} from "./colors";
import type { ThemeName } from "./deck-schema";
import { THEMES, type Theme } from "./themes";

/** The accent only decorates, so it merely must not vanish. */
const MIN_ACCENT_CONTRAST = 1.3;
const MIN_FILL_CONTRAST = 1.15;
const MUTED_SHARE = 0.25;
const LINE_SHARE = 0.8;
const FILL_SHARE = 0.85;

export type DeckColors = {
  accentColor?: string;
  backgroundColor?: string;
  textColor?: string;
};

export type SlideColors = {
  backgroundColor?: string;
  titleColor?: string;
  textColor?: string;
};

export type PagePalette = {
  background: string;
  title: string;
  text: string;
  muted: string;
  accent: string;
  tableHeaderFill: string;
  tableHeaderText: string;
  line: string;
  chartColors: string[];
};

export type PageStyle = { palette: PagePalette; adjustments: string[] };

type StyleInput = {
  theme?: ThemeName;
  kind: "cover" | "content";
  deck: DeckColors;
  slide: SlideColors;
  /** Charts show the accent as their first colour. */
  hasChart?: boolean;
};

/** The colour asked for, or undefined with a note when it cannot be read. */
export const readColor = (
  value: string | undefined,
  name: string,
  notes: string[]
): string | undefined => {
  if (!value) {
    return;
  }
  const color = parseHexColor(value);
  if (!color) {
    notes.push(
      `${name} ${quoteValue(value)} is not a hex colour, so it was ignored.`
    );
    return;
  }
  return color;
};

type ColorChoice = {
  requested: string | undefined;
  fallback: string;
  background: string;
  notes: string[];
};

export const pickTextColor = (
  name: string,
  { requested, fallback, background, notes }: ColorChoice
): string => {
  const isReadable = (candidate: string): boolean =>
    contrastRatio(candidate, background) >= MIN_TEXT_CONTRAST;
  if (requested && isReadable(requested)) {
    return requested;
  }
  const used = isReadable(fallback) ? fallback : readableOn(background);
  if (requested) {
    notes.push(
      `${name} #${requested} cannot be read on #${background}, so #${used} was used.`
    );
  }
  return used;
};

/** `lastResort` is taken when neither of the others shows. */
const pickAccent = (
  { requested, fallback, background, notes }: ColorChoice,
  lastResort: string
): string => {
  const isSeen = (candidate: string): boolean =>
    contrastRatio(candidate, background) >= MIN_ACCENT_CONTRAST;
  if (requested && isSeen(requested)) {
    return requested;
  }
  if (requested) {
    notes.push(
      `accentColor #${requested} is nearly invisible on #${background}, so it does not show there.`
    );
  }
  return isSeen(fallback) ? fallback : lastResort;
};

type Surfaces = Pick<
  PagePalette,
  "tableHeaderFill" | "tableHeaderText" | "line" | "chartColors"
>;

type SurfaceInput = {
  theme: Theme;
  accent: string | undefined;
  background: string;
  text: string;
  isRecoloured: boolean;
};

/** Table and chart colours, which follow the accent and the background. */
const resolveSurfaces = ({
  theme,
  accent,
  background,
  text,
  isRecoloured,
}: SurfaceInput): Surfaces => {
  if (!(accent || isRecoloured)) {
    const { tableHeaderFill, tableHeaderText, line, chartColors } = theme;
    return { tableHeaderFill, tableHeaderText, line, chartColors };
  }
  const fill =
    accent ??
    (contrastRatio(theme.tableHeaderFill, background) >= MIN_FILL_CONTRAST
      ? theme.tableHeaderFill
      : mixColors(text, background, FILL_SHARE));
  const isThemeTextReadable =
    !accent && contrastRatio(theme.tableHeaderText, fill) >= MIN_TEXT_CONTRAST;
  return {
    tableHeaderFill: fill,
    tableHeaderText: isThemeTextReadable
      ? theme.tableHeaderText
      : readableOn(fill),
    line: isRecoloured ? mixColors(text, background, LINE_SHARE) : theme.line,
    chartColors: accent
      ? deriveChartColors(accent, background)
      : theme.chartColors.map((color) => ensureVisible(color, background)),
  };
};

export const resolveStyle = ({
  theme: themeName = "light",
  kind,
  deck,
  slide,
  hasChart,
}: StyleInput): PageStyle => {
  const notes: string[] = [];
  const theme = THEMES[themeName];
  const base = kind === "cover" ? theme.cover : theme;
  const accent = readColor(deck.accentColor, "accentColor", notes);
  const ownBackground =
    readColor(slide.backgroundColor, "backgroundColor", notes) ??
    readColor(deck.backgroundColor, "backgroundColor", notes);
  // The filled cover of the colour theme takes the accent as its fill; a
  // background that was asked for applies to covers like to every slide.
  const isFilledCover =
    kind === "cover" && theme.cover.background !== theme.background;
  const background =
    ownBackground ?? (isFilledCover ? accent : undefined) ?? base.background;
  const ownText =
    readColor(slide.textColor, "textColor", notes) ??
    readColor(deck.textColor, "textColor", notes);
  const text = pickTextColor("textColor", {
    requested: ownText,
    fallback: base.text,
    background,
    notes,
  });
  const title = pickTextColor("titleColor", {
    requested: readColor(slide.titleColor, "titleColor", notes),
    fallback: text,
    background,
    notes,
  });
  const isRecoloured = background !== base.background || text !== base.text;
  const mixed = mixColors(text, background, MUTED_SHARE);
  const softer =
    contrastRatio(mixed, background) >= MIN_TEXT_CONTRAST ? mixed : text;
  const isFilledByAccent = isFilledCover && background === accent;
  const surfaces = resolveSurfaces({
    theme,
    accent,
    background,
    text,
    isRecoloured,
  });
  const [chartColor] = surfaces.chartColors;
  if (hasChart && accent && chartColor !== accent) {
    notes.push(
      `accentColor #${accent} is too faint for charts on #${background}, so charts use #${chartColor}.`
    );
  }
  return {
    palette: {
      background,
      title,
      text,
      muted: isRecoloured ? softer : base.muted,
      accent: isFilledByAccent
        ? text
        : pickAccent(
            { requested: accent, fallback: base.accent, background, notes },
            text
          ),
      ...surfaces,
    },
    adjustments: notes,
  };
};
