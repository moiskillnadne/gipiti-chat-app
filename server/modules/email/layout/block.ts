/**
 * One piece of a letter in both of its forms. A block builds the two from the
 * same values, so the HTML and the text version cannot drift apart.
 */
export type EmailBlock = {
  html: string;
  text: string;
};

export type EmailLink = {
  label: string;
  href: string;
};

export const TABLE_ATTRIBUTES =
  'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** Space below a block. Outlook ignores margins of tables, not cell padding. */
export const spaced = (html: string, bottom: number): string =>
  `<table ${TABLE_ATTRIBUTES} width="100%"><tbody><tr><td style="padding-bottom:${bottom}px">${html}</td></tr></tbody></table>`;

export const linkToText = ({ label, href }: EmailLink): string =>
  `${label}: ${href}`;
