/** Colour arithmetic. Colours are RRGGBB without "#". */

export const MIN_TEXT_CONTRAST = 4.5;
/** Chart series and decorations need less than text to be told apart. */
export const MIN_GRAPHIC_CONTRAST = 2;

const HEX_COLOR = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const SOFT_TEXT_COLORS = ["1C1B17", "F4F2EA"];
/** One of these two reaches 4.5:1 on any background. */
const PURE_TEXT_COLORS = ["000000", "FFFFFF"];
const VISIBILITY_STEP = 0.1;
/** Hue turns of the chart series, far ones first. */
const HUE_TURNS = [0, 180, 90, 270, 45, 225, 135, 315];
const MIN_CHART_SATURATION = 0.5;
const CHART_LIGHTNESS = { onLight: 0.4, onDark: 0.66 };

type Channels = [number, number, number];

/** RRGGBB of "#0af", "0A5FFF" or "#0A5FFF"; null for anything else. */
export const parseHexColor = (value: string): string | null => {
  const digits = value.trim().match(HEX_COLOR)?.[1];
  if (!digits) {
    return null;
  }
  const full =
    digits.length === 3
      ? Array.from(digits, (digit) => digit + digit).join("")
      : digits;
  return full.toUpperCase();
};

const toChannels = (color: string): Channels => [
  Number.parseInt(color.slice(0, 2), 16),
  Number.parseInt(color.slice(2, 4), 16),
  Number.parseInt(color.slice(4, 6), 16),
];

const toHex = (channels: Channels): string =>
  channels
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

/** Relative luminance of WCAG 2. */
const luminance = (color: string): number => {
  const [red, green, blue] = toChannels(color).map((channel) => {
    const share = channel / 255;
    return share <= 0.040_45 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** WCAG contrast ratio, from 1 to 21. */
export const contrastRatio = (first: string, second: string): number => {
  const [dark, light] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b
  );
  return (light + 0.05) / (dark + 0.05);
};

/** `color` moved toward `target` by a share from 0 to 1. */
export const mixColors = (
  color: string,
  target: string,
  share: number
): string => {
  const to = toChannels(target);
  const [red, green, blue] = toChannels(color).map(
    (channel, index) => channel + (to[index] - channel) * share
  );
  return toHex([red, green, blue]);
};

const strongestOn = (background: string, colors: string[]): string =>
  colors.reduce((best, color) =>
    contrastRatio(color, background) > contrastRatio(best, background)
      ? color
      : best
  );

/** A text colour that can be read on the background. */
export const readableOn = (background: string): string => {
  const soft = strongestOn(background, SOFT_TEXT_COLORS);
  return contrastRatio(soft, background) >= MIN_TEXT_CONTRAST
    ? soft
    : strongestOn(background, PURE_TEXT_COLORS);
};

/** The colour itself, or lightened or darkened until it shows. */
export const ensureVisible = (color: string, background: string): string => {
  const target = readableOn(background);
  for (let share = 0; share < 1; share += VISIBILITY_STEP) {
    const mixed = mixColors(color, target, share);
    if (contrastRatio(mixed, background) >= MIN_GRAPHIC_CONTRAST) {
      return mixed;
    }
  }
  return target;
};

const toHueAndSaturation = (color: string): [number, number] => {
  const [red, green, blue] = toChannels(color).map((channel) => channel / 255);
  const max = Math.max(red, green, blue);
  const range = max - Math.min(red, green, blue);
  if (range === 0) {
    return [0, 0];
  }
  const lightness = max - range / 2;
  const saturation = range / (1 - Math.abs(2 * lightness - 1));
  const sector = {
    [red]: (green - blue) / range,
    [green]: (blue - red) / range + 2,
    [blue]: (red - green) / range + 4,
  }[max];
  return [(sector * 60 + 360) % 360, saturation];
};

const fromHsl = (
  hue: number,
  saturation: number,
  lightness: number
): string => {
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number): number => {
    const k = (offset + hue / 30) % 12;
    const shift = Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return (lightness - amplitude * shift) * 255;
  };
  return toHex([channel(0), channel(8), channel(4)]);
};

/** Eight series colours that start with the accent. */
export const deriveChartColors = (
  accent: string,
  background: string
): string[] => {
  const [hue, saturation] = toHueAndSaturation(accent);
  // A background that takes light text is a dark one.
  const isDark = luminance(readableOn(background)) > luminance(background);
  const lightness = isDark ? CHART_LIGHTNESS.onDark : CHART_LIGHTNESS.onLight;
  return HUE_TURNS.map((turn) =>
    ensureVisible(
      turn === 0
        ? accent
        : fromHsl(
            (hue + turn) % 360,
            Math.max(MIN_CHART_SATURATION, saturation),
            lightness
          ),
      background
    )
  );
};
