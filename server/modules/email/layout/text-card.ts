import { type EmailBlock, type EmailLink, linkToText } from "./block";
import { cardHtml } from "./card";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";

type TextCardProps = {
  title: string;
  description: string;
  link?: EmailLink;
  spaceAfter?: number;
};

/** An underlined link of a card, 44 px high. */
export const cardLinkHtml = ({ label, href }: EmailLink): string =>
  `<a href="${escapeHtml(href)}" style="display:block;padding:12px 0;font:500 15px/20px ${EMAIL_FONT};color:${EMAIL_COLORS.ink};text-decoration:underline">${escapeHtml(label)}</a>`;

export const textCard = ({
  title,
  description,
  link,
  spaceAfter,
}: TextCardProps): EmailBlock => {
  const body = `<span style="display:block;font:500 16px/22px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">${escapeHtml(title)}</span><span style="display:block;padding-top:4px;font:400 15px/22px ${EMAIL_FONT};color:${EMAIL_COLORS.intro}">${escapeHtml(description)}</span>${link ? cardLinkHtml(link) : ""}`;
  const text = `${title}\n${description}`;

  return {
    html: cardHtml(
      `<tr><td style="padding:14px 16px ${link ? 4 : 14}px">${body}</td></tr>`,
      spaceAfter
    ),
    text: link ? `${text}\n${linkToText(link)}` : text,
  };
};
