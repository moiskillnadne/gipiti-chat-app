import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EDITION_NOTICE } from "@/lib/legal/edition-notice";

import {
  EditionNoticeFrame,
  type EditionNoticeTexts,
} from "../edition-notice-frame";
import { loadEditionNotice } from "../load-edition-notice";

vi.mock("server-only", () => ({}));

const OFFER_LINK = /href="\/legal\/offer"[^>]*target="_blank"/;
const PRIVACY_LINK = /href="\/legal\/privacy"[^>]*target="_blank"/;

const render = (texts: EditionNoticeTexts | null): string =>
  renderToStaticMarkup(
    createElement(EditionNoticeFrame, {
      layout: "screen",
      texts,
      // biome-ignore lint/correctness/noChildrenProp: a `.ts` test, and the props type requires children
      children: createElement("p", null, "page"),
    })
  );

describe("the notice about a new edition", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2027-01-10T12:00:00+03:00") });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("tells it with links that open in a new tab", async () => {
    // Act
    const markup = render(await loadEditionNotice(undefined));

    // Assert
    expect(markup).toContain(">Закрыть уведомление</span>");
    expect(markup).toMatch(OFFER_LINK);
    expect(markup).toMatch(PRIVACY_LINK);
    expect(markup).toContain("Изменения оферты действуют с 9 января,");
    expect(markup).toContain(
      "о поиске по чатам — с 10 января, пункты 6.7 и 8.6 и изменения пунктов 5.7 и 6.3 — с 11 января 2027 г."
    );
  });

  it("is not told again once closed", async () => {
    expect(await loadEditionNotice(EDITION_NOTICE.id)).toBeNull();
  });

  it("leaves the page alone when there is nothing to tell", () => {
    const markup = render(null);

    expect(markup).not.toContain("<aside");
    expect(markup).toContain("<p>page</p>");
  });
});
