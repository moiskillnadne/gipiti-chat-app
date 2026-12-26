/** How much wider than Arial the common fonts of templates set text. */

import { resolveFont } from "./fonts";

const TEMPLATE_FONTS: ReadonlyMap<string, number> = new Map(
  Object.entries({
    aptos: 1.05,
    "aptos display": 1.05,
    calibri: 1,
    "calibri light": 1,
    cambria: 1.05,
    "century gothic": 1.2,
    "gill sans mt": 1,
    helvetica: 1,
    "helvetica neue": 1.04,
    "open sans": 1.15,
    roboto: 1.02,
    "segoe ui": 1.08,
  })
);

/** For a theme font nothing is known about. */
const OTHER_FONT_FACTOR = 1.15;

export const templateWidthFactor = (name: string): number => {
  const checked = resolveFont(name);
  return (
    TEMPLATE_FONTS.get(name.toLowerCase()) ??
    (checked.isChecked ? checked.widthFactor : OTHER_FONT_FACTOR)
  );
};
