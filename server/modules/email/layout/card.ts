import { spaced, TABLE_ATTRIBUTES } from "./block";
import { EMAIL_COLORS } from "./colors";

export const CARD_SPACE = 24;

/** The white frame around table rows; `spaceAfter` is 0 when a note follows. */
export const cardHtml = (
  rowsHtml: string,
  spaceAfter: number = CARD_SPACE
): string =>
  spaced(
    `<table ${TABLE_ATTRIBUTES} width="100%" style="border-collapse:separate;border-spacing:0;background:${EMAIL_COLORS.card};border:1px solid ${EMAIL_COLORS.rule};border-radius:16px"><tbody>${rowsHtml}</tbody></table>`,
    spaceAfter
  );

/** The line under a row starts at the text; the last row has none. */
export const rowBorder = (isLast: boolean): string =>
  isLast ? "" : `border-bottom:1px solid ${EMAIL_COLORS.rule};`;
