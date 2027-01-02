import type { EmailBlock } from "./block";
import { cardHtml } from "./card";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

type AmountProps = {
  label: string;
  /** Whole rubles, already grouped. */
  whole: string;
  /** What follows them at a smaller size: «,40 ₽». */
  rest: string;
  caption: string;
};

const captionStyle = `margin:0;font:400 14px/20px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}`;

/** The sum that the letter is about; it is the heading of the letter. */
export const amount = ({
  label,
  whole,
  rest,
  caption,
}: AmountProps): EmailBlock => ({
  html: `<div style="padding:0 4px 24px"><p style="${captionStyle}">${escapeHtml(label)}</p><h1 style="margin:0;font:300 56px/60px ${EMAIL_FONT};letter-spacing:-0.03em;color:${EMAIL_COLORS.ink}">${escapeHtml(whole)}<span style="font-size:28px;color:${EMAIL_COLORS.intro}">${escapeHtml(rest)}</span></h1><p style="${captionStyle}">${escapeHtml(caption)}</p></div>`,
  text: `${label}\n${whole}${rest}\n${caption}`,
});

const CODE_GROUP = /^(\d{3})(\d{3})$/;

/**
 * The code is split in two threes on screen only: the text version has it
 * whole, so that a copied code has no space in it.
 */
export const codeCard = (code: string, caption: string): EmailBlock => ({
  html: cardHtml(
    `<tr><td align="center" style="padding:20px 16px;text-align:center"><span style="display:block;white-space:nowrap;font:300 42px/50px ${EMAIL_FONT};letter-spacing:4px;color:${EMAIL_COLORS.ink}">${escapeHtml(code.replace(CODE_GROUP, "$1\u00a0$2"))}</span><span style="display:block;padding-top:4px;${captionStyle}">${escapeHtml(caption)}</span></td></tr>`
  ),
  text: `${code}\n${caption}`,
});
