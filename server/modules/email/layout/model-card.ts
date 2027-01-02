import { type EmailBlock, type EmailLink, linkToText } from "./block";
import { cardHtml } from "./card";
import { EMAIL_COLORS, EMAIL_FONT } from "./colors";
import { escapeHtml } from "./escape-html";
import { cardLinkHtml } from "./text-card";

type ModelCardProps = {
  name: string;
  price: string;
  role: string;
  /** The request as the reader sees it; the link carries the full text. */
  request: string;
  link: EmailLink;
  image?: { src: string; alt: string };
};

const MODEL_CARD_SPACE = 12;

const imageRow = ({ src, alt }: { src: string; alt: string }): string =>
  `<tr><td><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="566" style="display:block;border:0;width:100%;height:auto;border-radius:15px 15px 0 0;font:400 13px/18px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}"></td></tr>`;

export const modelCard = ({
  name,
  price,
  role,
  request,
  link,
  image,
}: ModelCardProps): EmailBlock => {
  const title = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tbody><tr><td valign="baseline" style="font:500 17px/23px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">${escapeHtml(name)}</td><td valign="baseline" align="right" style="padding-left:8px;font:400 14px/23px ${EMAIL_FONT};color:${EMAIL_COLORS.muted}">${escapeHtml(price)}</td></tr></tbody></table>`;
  const body = `${title}<p style="margin:0;padding:6px 0 10px;font:400 15px/22px ${EMAIL_FONT};color:${EMAIL_COLORS.intro}">${escapeHtml(role)}</p><p style="margin:0;padding:12px 14px;border-radius:12px;background:${EMAIL_COLORS.quiet};font:400 15px/22px ${EMAIL_FONT};color:${EMAIL_COLORS.ink}">${escapeHtml(request)}</p>${cardLinkHtml(link)}`;

  return {
    html: cardHtml(
      `${image ? imageRow(image) : ""}<tr><td style="padding:14px 16px 4px">${body}</td></tr>`,
      MODEL_CARD_SPACE
    ),
    text: `${name}, ${price}\n${role}\n${request}\n${linkToText(link)}`,
  };
};
