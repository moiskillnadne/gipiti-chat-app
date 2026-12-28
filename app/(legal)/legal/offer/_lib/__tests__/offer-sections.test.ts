import { describe, expect, it } from "vitest";

import { serverMessages as messages } from "@/lib/i18n/server-dictionary";

import { isSubheading, OFFER_SECTIONS } from "../offer-sections";

type SectionMessages = Record<string, string>;

const offerSections = (
  messages as {
    legal: { offer: { sections: Record<string, SectionMessages> } };
  }
).legal.offer.sections;

describe("offer sections", () => {
  it("lists every section of the messages, in the order of their numbers", () => {
    // Arrange
    const listedIds = OFFER_SECTIONS.map(({ id }) => id);

    // Act
    const titleNumbers = listedIds.map((id) =>
      Number.parseInt(offerSections[id]?.title ?? "", 10)
    );

    // Assert
    expect(new Set(listedIds)).toEqual(new Set(Object.keys(offerSections)));
    expect(titleNumbers).toEqual(listedIds.map((_, index) => index + 1));
  });

  it.each(
    OFFER_SECTIONS.map((section, index) => ({ ...section, number: index + 1 }))
  )(
    "numbers the clauses of $id in order and leaves no message unused",
    ({ id, parts, number }) => {
      // Arrange
      const sectionMessages = offerSections[id];
      const clauses = parts.filter((part) => !isSubheading(part));

      // Act
      const clauseTexts = clauses.map((part) => sectionMessages[part]);

      // Assert
      clauseTexts.forEach((text, index) => {
        expect(text?.startsWith(`${number}.${index + 1}. `)).toBe(true);
      });
      expect(new Set(Object.keys(sectionMessages))).toEqual(
        new Set(["title", ...parts])
      );
    }
  );
});
