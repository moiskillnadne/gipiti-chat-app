import type { EmailBlock } from "./block";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

export const heading = (title: string): EmailBlock => ({
  html: `<h1 style="margin:0;padding:0 4px 12px;font:300 30px/36px ${EMAIL_FONT};letter-spacing:-0.02em;color:${EMAIL_COLORS.ink}">${escapeHtml(title)}</h1>`,
  text: title,
});

/** The introduction and every other plain paragraph. */
export const paragraph = (text: string): EmailBlock => ({
  html: `<p style="margin:0;padding:0 4px 24px;font:400 16px/24px ${EMAIL_FONT};color:${EMAIL_COLORS.intro}">${escapeHtml(text)}</p>`,
  text,
});

export const groupTitle = (title: string): EmailBlock => ({
  html: `<p style="margin:0;padding:0 16px 8px;font:400 14px/20px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}">${escapeHtml(title)}</p>`,
  text: title,
});

/** Stands right under a card, which then leaves no space of its own. */
export const note = (text: string): EmailBlock => ({
  html: `<p style="margin:0;padding:8px 16px 24px;font:400 13px/19px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}">${escapeHtml(text)}</p>`,
  text,
});

const SIGNATURE_NAME = "Виктор, GIPITI";

export const signature = (lead: string): EmailBlock => ({
  html: `<p style="margin:0;padding:0 4px 24px;font:400 16px/24px ${EMAIL_FONT};color:${EMAIL_COLORS.intro}">${escapeHtml(lead)}<br><span style="color:${EMAIL_COLORS.ink}">${SIGNATURE_NAME}</span></p>`,
  text: `${lead}\n${SIGNATURE_NAME}`,
});
