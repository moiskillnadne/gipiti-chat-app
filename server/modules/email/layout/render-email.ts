import type { EmailBlock } from "./block";
import { spaced, TABLE_ATTRIBUTES } from "./block";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

export type RenderedEmail = {
  subject: string;
  preheader: string;
  html: string;
  text: string;
};

type RenderEmailProps = {
  subject: string;
  preheader: string;
  /** The site's address, for the logo. */
  appUrl: string;
  blocks: EmailBlock[];
  footer: EmailBlock;
};

/** Keeps the start of the letter out of the preview in a list of letters. */
const PREHEADER_FILLER = "&#847;&zwnj;&nbsp;".repeat(80);

const headerHtml = (appUrl: string): string =>
  spaced(
    `<table ${TABLE_ATTRIBUTES}><tbody><tr><td width="44" style="width:44px"><img src="${escapeHtml(appUrl)}/images/email/mark.png" alt="" width="44" height="44" style="display:block;border:0;width:44px;height:44px"></td><td style="padding-left:10px;font:500 18px/24px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">GIPITI</td></tr></tbody></table>`,
    24
  );

/** One letter for a phone and a computer: tables and inline styles only. */
export const renderEmail = ({
  subject,
  preheader,
  appUrl,
  blocks,
  footer,
}: RenderEmailProps): RenderedEmail => {
  const content = [...blocks, footer];
  const html = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${EMAIL_COLORS.paper};color:${EMAIL_COLORS.ink}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}${PREHEADER_FILLER}</div>
<table ${TABLE_ATTRIBUTES} width="100%" style="background:${EMAIL_COLORS.paper}"><tbody><tr><td align="center">
<table ${TABLE_ATTRIBUTES} width="100%" style="max-width:600px"><tbody><tr><td style="padding:24px 16px 28px;text-align:left">
${headerHtml(appUrl)}
${content.map((block) => block.html).join("\n")}
</td></tr></tbody></table>
</td></tr></tbody></table>
</body>
</html>`;

  return {
    subject,
    preheader,
    html,
    text: ["GIPITI", ...content.map((block) => block.text)].join("\n\n"),
  };
};
