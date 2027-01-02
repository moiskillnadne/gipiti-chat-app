import type { EmailBlock } from "./block";
import { cardHtml, rowBorder } from "./card";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

export type PriceRow = {
  name: string;
  detail: string;
  price: string;
  count: string;
};

/** Column heads: the name, the price of one, how many for a sum. */
export type PriceTableHead = readonly [string, string, string];

const headCell = (label: string, width: string, style: string): string =>
  `<th scope="col" width="${width}" style="width:${width};border-bottom:1px solid ${EMAIL_COLORS.rule};font:400 13px/18px ${EMAIL_FONT};color:${EMAIL_COLORS.muted};${style}">${escapeHtml(label)}</th>`;

const rowHtml = (
  { name, detail, price, count }: PriceRow,
  isLast: boolean
): string => {
  const border = rowBorder(isLast);
  const numberStyle = `${border}text-align:right;vertical-align:top;font:400 16px/21px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}`;

  return `<tr><th scope="row" style="${border}padding:11px 0 11px 16px;text-align:left;font-weight:400"><span style="display:block;font:400 16px/21px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">${escapeHtml(name)}</span><span style="display:block;padding-top:2px;font:400 13px/18px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}">${escapeHtml(detail)}</span></th><td style="${numberStyle};padding:11px 0">${escapeHtml(price)}</td><td style="${numberStyle};padding:11px 16px 11px 0">${escapeHtml(count)}</td></tr>`;
};

/** A real data table inside the card, so it keeps its heads for a reader. */
export const priceTable = (
  head: PriceTableHead,
  rows: PriceRow[]
): EmailBlock => {
  const [nameHead, priceHead, countHead] = head;
  const body = rows
    .map((row, index) => rowHtml(row, index === rows.length - 1))
    .join("");
  const table = `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse"><thead><tr>${headCell(nameHead, "50%", "padding:11px 0 9px 16px;text-align:left")}${headCell(priceHead, "21%", "padding:11px 0 9px;text-align:right")}${headCell(countHead, "29%", "padding:11px 16px 9px 0;text-align:right")}</tr></thead><tbody>${body}</tbody></table>`;

  return {
    html: cardHtml(`<tr><td>${table}</td></tr>`, 0),
    text: [
      head.join(" · "),
      ...rows.map(
        ({ name, detail, price, count }) =>
          `${name}, ${detail} · ${price} · ${count}`
      ),
    ].join("\n"),
  };
};
