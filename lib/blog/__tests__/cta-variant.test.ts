import { describe, expect, it } from "vitest";

import { resolveBlogCtaVariant } from "../cta-variant";

describe("resolveBlogCtaVariant", () => {
  it("gives a developers post the developers CTA when the section is on", () => {
    expect(resolveBlogCtaVariant("Разработчикам", true)).toBe("developers");
  });

  it("falls back to the chat CTA while the section is off", () => {
    expect(resolveBlogCtaVariant("Разработчикам", false)).toBe("chat");
  });

  it.each(["Гайды", "Анонсы"])("keeps the chat CTA for %s", (category) => {
    expect(resolveBlogCtaVariant(category, true)).toBe("chat");
  });
});
