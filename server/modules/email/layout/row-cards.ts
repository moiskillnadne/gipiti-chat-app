import { type EmailBlock, TABLE_ATTRIBUTES } from "./block";
import { cardHtml, rowBorder } from "./card";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

export type EmailRow = {
  title: string;
  description: string;
  /** With a link the whole row leads there and ends with «›». */
  href?: string;
};

export type NumberedTip = {
  title: string;
  description: string;
};

const rowText = (title: string, description: string): string =>
  `<span style="display:block;font:400 16px/21px ${EMAIL_FONT}">${escapeHtml(title)}</span><span style="display:block;padding-top:3px;font:400 13px/18px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}">${escapeHtml(description)}</span>`;

const SPACER = '<td width="16" style="width:16px"></td>';

const rowHtml = (
  { title, description, href }: EmailRow,
  isLast: boolean
): string => {
  const border = rowBorder(isLast);

  if (!href) {
    return `<tr>${SPACER}<td style="${border}padding:13px 0;color:${EMAIL_COLORS.ink}">${rowText(title, description)}</td>${SPACER}</tr>`;
  }

  const address = escapeHtml(href);

  return `<tr>${SPACER}<td style="${border}"><a href="${address}" style="display:block;padding:13px 0;text-decoration:none;color:${EMAIL_COLORS.ink}">${rowText(title, description)}</a></td><td width="34" style="width:34px;${border}padding-right:16px;text-align:right;font:400 22px/22px ${EMAIL_FONT}"><a href="${address}" aria-hidden="true" tabindex="-1" style="color:${EMAIL_COLORS.muted};text-decoration:none;display:block;padding:12px 0">›</a></td></tr>`;
};

const rowToText = ({ title, description, href }: EmailRow): string =>
  `${href ? `${title}: ${href}` : title}\n${description}`;

export const rowsCard = (
  rows: EmailRow[],
  spaceAfter?: number
): EmailBlock => ({
  html: cardHtml(
    rows.map((row, index) => rowHtml(row, index === rows.length - 1)).join(""),
    spaceAfter
  ),
  text: rows.map(rowToText).join("\n\n"),
});

const tipHtml = (
  { title, description }: NumberedTip,
  position: number,
  isLast: boolean
): string => {
  const circle = `<table ${TABLE_ATTRIBUTES}><tbody><tr><td width="26" height="26" align="center" style="width:26px;height:26px;border-radius:13px;background:${EMAIL_COLORS.quiet};font:500 13px/26px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">${position}</td></tr></tbody></table>`;

  return `<tr>${SPACER}<td width="38" valign="top" style="width:38px;padding:13px 0">${circle}</td><td style="${rowBorder(isLast)}padding:15px 0 13px"><span style="display:block;font:500 16px/22px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">${escapeHtml(title)}</span><span style="display:block;padding-top:4px;font:400 15px/22px ${EMAIL_FONT};color:${EMAIL_COLORS.intro}">${escapeHtml(description)}</span></td>${SPACER}</tr>`;
};

export const tipsCard = (tips: NumberedTip[]): EmailBlock => ({
  html: cardHtml(
    tips
      .map((tip, index) => tipHtml(tip, index + 1, index === tips.length - 1))
      .join("")
  ),
  text: tips
    .map(
      ({ title, description }, index) =>
        `${index + 1}. ${title}\n${description}`
    )
    .join("\n\n"),
});
