import { describe, expect, it } from "vitest";

import { HOME_DESCRIPTION, HOME_TITLE, homeMetadata } from "../home-metadata";

describe("home metadata", () => {
  it("carries the agreed wording", () => {
    expect(HOME_TITLE).toBe(
      "GIPITI (Джипити) — ChatGPT и нейросети на русском без VPN"
    );
    expect(HOME_DESCRIPTION).toBe(
      "Джипити на русском онлайн, без VPN: ChatGPT, Gemini, Claude и Grok. Начать можно бесплатно — до\u00a0200\u00a0₽ бонусов, карта не нужна."
    );
  });

  it("shares the same wording in link previews", () => {
    expect(homeMetadata.openGraph).toMatchObject({
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
    });
  });
});
