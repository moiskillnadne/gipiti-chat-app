import {
  type EmailBlock,
  type EmailLink,
  linkToText,
  spaced,
  TABLE_ATTRIBUTES,
} from "./block";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

/**
 * The one button of a letter, 48 px high; `spaceAfter` is 0 when a note
 * follows.
 */
export const button = (link: EmailLink, spaceAfter = 24): EmailBlock => ({
  html: spaced(
    `<table ${TABLE_ATTRIBUTES} width="100%"><tbody><tr><td style="border-radius:12px;background:${EMAIL_COLORS.ink};text-align:center"><a href="${escapeHtml(link.href)}" style="display:block;padding:14px 20px;font:500 16px/20px ${EMAIL_FONT};color:${EMAIL_COLORS.paper};text-decoration:none">${escapeHtml(link.label)}</a></td></tr></tbody></table>`,
    spaceAfter
  ),
  text: linkToText(link),
});
