import type { RenderedEmail } from "../../layout/render-email";
import { getLowBalanceEmail } from "../low-balance";
import { getModelsEmail } from "../models";
import { getSavingEmail } from "../saving";
import { getWelcomeEmail } from "../welcome";
import { getWinBackEmail } from "../win-back";

export const APP_URL = "https://example.test";
const HIDDEN_PREHEADER = /<div style="display:none[^>]*>.*?<\/div>/s;
const TAG = /<[^>]+>/g;
const SPACES = /\s+/;

export const SUBSCRIBER = {
  appUrl: APP_URL,
  unsubscribeUrl: `${APP_URL}/email/unsubscribe?token=a&b=1`,
  consentDate: new Date("2027-01-12T12:00:00Z"),
};

export const WELCOME = {
  appUrl: APP_URL,
  subscribeUrl: `${APP_URL}/email/subscribe?token=t`,
  isSubscribed: false,
};

export const NOW = new Date("2027-01-24T08:00:00Z");

export const lowBalance = (balanceMinor: number): RenderedEmail =>
  getLowBalanceEmail({ ...SUBSCRIBER, balanceMinor, now: NOW });

export const winBack = (isAppPageShown: boolean): RenderedEmail =>
  getWinBackEmail({
    ...SUBSCRIBER,
    isAppPageShown,
    lastMessageAt: new Date("2027-01-14T12:00:00Z"),
  });

export const allLetters = (): RenderedEmail[] => [
  getWelcomeEmail(WELCOME),
  getModelsEmail(SUBSCRIBER),
  getSavingEmail(SUBSCRIBER),
  lowBalance(6240),
  lowBalance(340),
  winBack(true),
  winBack(false),
];

const decode = (value: string): string =>
  value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");

export const hrefsOf = (html: string): string[] =>
  [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => decode(href));

/** The words a reader sees in the HTML version, without the preheader. */
export const visibleWordsOf = (html: string): string[] =>
  decode(
    html
      .slice(html.indexOf("<body"))
      .replace(HIDDEN_PREHEADER, "")
      .replace(TAG, " ")
  )
    .split(SPACES)
    .filter((word) => !["", "›", "·"].includes(word));
