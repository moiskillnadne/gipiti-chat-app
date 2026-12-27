import { describe, expect, it } from "vitest";

import {
  API_KEYS_MIN_PAID_MAJOR_UNITS,
  API_TURN_SLOT_LIMIT,
  API_USAGE_MARKUP,
} from "@/lib/billing/constants";
import { MAX_ACTIVE_API_KEYS } from "@/server/modules/api-keys/policy";

import {
  developersDifferencesSection,
  developersFaqItems,
  developersInternalHrefs,
  developersStepsSection,
  developersUnsupportedSection,
} from "../developers-content";
import { buildDevelopersFaqJsonLd } from "../developers-json-ld";

const KNOWN_PUBLIC_PATHS = new Set([
  "/register",
  "/account/api-keys",
  "/developers/docs",
  "/developers/docs#docs-models-title",
]);

describe("developers content", () => {
  it("has a question and an answer in every FAQ item", () => {
    expect(developersFaqItems.length).toBeGreaterThan(0);
    for (const item of developersFaqItems) {
      expect(item.question.trim()).not.toBe("");
      expect(item.answer.trim()).not.toBe("");
    }
  });

  it("links only to known public paths", () => {
    const unknownHrefs = developersInternalHrefs.filter(
      (href) => !KNOWN_PUBLIC_PATHS.has(href)
    );

    expect(unknownHrefs).toEqual([]);
  });

  it("states the numbers the code enforces", () => {
    const stepsText = JSON.stringify(developersStepsSection);
    const cardsText = JSON.stringify(developersDifferencesSection);
    const limitsText = developersUnsupportedSection.items.join(" ");
    const faqText = JSON.stringify(developersFaqItems);

    expect(stepsText).toContain(`${API_KEYS_MIN_PAID_MAJOR_UNITS} ₽`);
    expect(cardsText).toContain(`До ${MAX_ACTIVE_API_KEYS} ключей`);
    expect(limitsText).toContain(`до ${API_TURN_SLOT_LIMIT} запросов`);
    expect(faqText).toContain(String(API_USAGE_MARKUP).replace(".", ","));
  });

  it("emits a FAQPage with one question per item", () => {
    const faqJsonLd = buildDevelopersFaqJsonLd();

    expect(faqJsonLd["@type"]).toBe("FAQPage");
    expect(faqJsonLd.mainEntity).toHaveLength(developersFaqItems.length);
  });
});
