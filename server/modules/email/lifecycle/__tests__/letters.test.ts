import { describe, expect, it } from "vitest";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { EMAIL_PRICES, isEmailPricesOutdated } from "../prices";
import { getWelcomeEmail } from "../welcome";
import {
  APP_URL,
  allLetters,
  hrefsOf,
  visibleWordsOf,
  WELCOME,
  winBack,
} from "./fixtures";

const TOKEN_PAGE_PATH = "/email/";
const PREHEADER_START =
  /^<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">/;
const SELLING_WORDS = /₽|пополн|скидк|акци/i;

describe("every letter", () => {
  it("has in its text version the words of the HTML one and every link", () => {
    for (const { html, text } of allLetters()) {
      // Substrings: the sum is set in two sizes, and so in two pieces.
      expect(
        visibleWordsOf(html).filter((word) => !text.includes(word))
      ).toEqual([]);
      expect(hrefsOf(html).filter((href) => !text.includes(href))).toEqual([]);
    }
  });

  it("opens the body with the preheader", () => {
    for (const { html, preheader } of allLetters()) {
      const body = html.slice(html.indexOf("<body"));

      expect(body.slice(body.indexOf(">") + 1).trimStart()).toMatch(
        PREHEADER_START
      );
      expect(body).toContain(preheader);
    }
  });

  it("asks only for models that the picker offers", () => {
    const pickableIds = pickableChatModels.map((model) => model.id);
    const requested = allLetters()
      .flatMap(({ html }) => hrefsOf(html))
      .flatMap((href) => new URL(href).searchParams.get("model") ?? []);

    expect(requested.length).toBeGreaterThan(0);
    expect(requested.filter((model) => !pickableIds.includes(model))).toEqual(
      []
    );
  });

  it("marks every link to the site, but not unsubscribe and subscribe", () => {
    const links = allLetters()
      .flatMap(({ html }) => hrefsOf(html))
      .filter((href) => href.startsWith(APP_URL));

    for (const href of links) {
      const isTokenPage = href.includes(TOKEN_PAGE_PATH);

      expect(new URL(href).searchParams.get("utm_source")).toBe(
        isTokenPage ? null : "email"
      );
    }
  });
});

describe("welcome letter", () => {
  it("has no prices, top-up or promotion in either version", () => {
    const { subject, preheader, html, text } = getWelcomeEmail(WELCOME);

    for (const part of [subject, preheader, html, text]) {
      expect(part).not.toMatch(SELLING_WORDS);
    }
  });

  it("does not invite a reader who has subscribed", () => {
    const subscribed = getWelcomeEmail({ ...WELCOME, isSubscribed: true });

    expect(subscribed.text).not.toContain(WELCOME.subscribeUrl);
    expect(getWelcomeEmail(WELCOME).text).toContain(WELCOME.subscribeUrl);
  });

  it("escapes a value of the caller in the HTML version only", () => {
    const subscribeUrl = `${APP_URL}/s?token="><script>`;

    const { html, text } = getWelcomeEmail({ ...WELCOME, subscribeUrl });

    expect(html).not.toContain("<script>");
    expect(html).toContain("token=&quot;&gt;&lt;script&gt;");
    expect(text).toContain(subscribeUrl);
  });
});

describe("win-back letter", () => {
  it("names four things with the app page and three without it", () => {
    const withApp = winBack(true);
    const withoutApp = winBack(false);

    expect(withApp.subject).toBe("Четыре дела для GIPITI");
    expect(withApp.text).toContain("Продолжить с телефона");
    expect(withoutApp.subject).toBe("Три дела для GIPITI");
    expect(withoutApp.text).toContain("Три дела, которые можно поручить");
    expect(withoutApp.text).not.toContain("Продолжить с телефона");
  });

  it("dates the last message and the consent in Moscow", () => {
    const { text } = winBack(true);

    expect(text).toContain("вы писали в чат 14 января");
    expect(text).toContain("включили советы GIPITI 12 января");
  });
});

describe("isEmailPricesOutdated", () => {
  const daysAfter = (days: number): Date =>
    new Date(
      new Date(EMAIL_PRICES.takenOn).getTime() + days * 24 * 60 * 60 * 1000
    );

  it("is false for 90 days and true after them", () => {
    expect(isEmailPricesOutdated(daysAfter(90))).toBe(false);
    expect(isEmailPricesOutdated(daysAfter(91))).toBe(true);
  });
});
