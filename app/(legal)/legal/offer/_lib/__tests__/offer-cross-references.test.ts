import { describe, expect, it } from "vitest";

import { serverMessages as messages } from "@/lib/i18n/server-dictionary";

import { OFFER_SECTIONS } from "../offer-sections";

const offerSections = (
  messages as {
    legal: { offer: { sections: Record<string, Record<string, string>> } };
  }
).legal.offer.sections;

const offerTexts = OFFER_SECTIONS.flatMap(({ id }) =>
  Object.values(offerSections[id] ?? {})
);

/** «раздел 4», «разделе 17», «разделов 6 и 8» */
const SECTION_REFERENCE =
  /раздел(?:а|е|у|ы|ом|ов|ах)?\s+(\d+(?:(?:,\s*|\s+и\s+)\d+)*)/giu;
/** «пункт 5.2», «пункта 6.2»; a law article («пунктом 2 статьи») has no dot */
const CLAUSE_REFERENCE = /пункт(?:а|е|у|ы|ом|ов|ах)?\s+(\d+\.\d+)/giu;

describe("offer cross-references", () => {
  it("names only sections that the offer lists", () => {
    // Arrange
    const sectionNumbers = OFFER_SECTIONS.map((_, index) => index + 1);

    // Act
    const referenced = offerTexts.flatMap((text) =>
      [...text.matchAll(SECTION_REFERENCE)].flatMap(([, list]) =>
        (list.match(/\d+/g) ?? []).map(Number)
      )
    );

    // Assert
    expect(referenced.length).toBeGreaterThan(0);
    expect(
      referenced.filter((number) => !sectionNumbers.includes(number))
    ).toEqual([]);
  });

  it("names only clauses that exist", () => {
    // Arrange
    const clauseNumbers = offerTexts.map((text) => text.split(". ")[0]);

    // Act
    const referenced = offerTexts.flatMap((text) =>
      [...text.matchAll(CLAUSE_REFERENCE)].map(([, number]) => number)
    );

    // Assert
    expect(referenced.length).toBeGreaterThan(0);
    expect(
      referenced.filter((number) => !clauseNumbers.includes(number))
    ).toEqual([]);
  });
});
