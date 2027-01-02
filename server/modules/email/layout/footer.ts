import { type EmailBlock, type EmailLink, linkToText } from "./block";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

/** A line is words, or a few links side by side. */
export type FooterLine = string | { lead?: string; links: EmailLink[] };

const LEGAL_LINE = "ИП Рябков В. А., ИНН 780448416731, gipiti.ru";

/** Tall enough to be tapped, without moving the line around it. */
const footerLinkHtml = ({ label, href }: EmailLink): string =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 0;margin:-12px 0;color:${EMAIL_COLORS.muted};text-decoration:underline">${escapeHtml(label)}</a>`;

const lineHtml = (line: FooterLine): string => {
  if (typeof line === "string") {
    return escapeHtml(line);
  }

  const lead = line.lead ? `${escapeHtml(line.lead)} ` : "";

  return `${lead}${line.links.map(footerLinkHtml).join(" · ")}`;
};

const lineText = (line: FooterLine): string => {
  if (typeof line === "string") {
    return line;
  }

  const links = line.links
    .map((link) =>
      link.href.startsWith("mailto:") ? link.label : linkToText(link)
    )
    .join("\n");

  return line.lead ? `${line.lead} ${links}` : links;
};

/**
 * The legal line closes the footer of every letter. The block before leaves the
 * 24 px above the footer.
 */
export const footer = (lines: FooterLine[]): EmailBlock => {
  const allLines = [...lines, LEGAL_LINE];

  return {
    html: `<div style="padding:0 4px">${allLines
      .map(
        (line, index) =>
          `<p style="margin:0;padding-top:${index > 0 ? 8 : 0}px;font:400 13px/20px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}">${lineHtml(line)}</p>`
      )
      .join("")}</div>`,
    text: allLines.map(lineText).join("\n"),
  };
};
