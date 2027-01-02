import { describe, expect, it } from "vitest";

import { serverMessages as messages } from "@/lib/i18n/server-dictionary";

import { PRIVACY_SECTIONS, type PrivacyBlock } from "../privacy-sections";

const privacySections = (
  messages as {
    legal: { privacy: { sections: Record<string, Record<string, string>> } };
  }
).legal.privacy.sections;

const toMessageKeys = (block: PrivacyBlock): string[] => {
  switch (block.type) {
    case "list":
      return block.keys;
    case "rows":
      return block.rows.flatMap(({ label, value }) => [label, value]);
    default:
      return [block.key];
  }
};

describe("privacy policy sections", () => {
  it("lists every section of the messages", () => {
    const listedIds = PRIVACY_SECTIONS.map(({ id }) => id);

    expect(new Set(listedIds)).toEqual(new Set(Object.keys(privacySections)));
  });

  it.each(PRIVACY_SECTIONS)(
    "shows every message of $id and asks for no missing one",
    ({ id, blocks }) => {
      // Arrange
      const sectionMessages = privacySections[id];

      // Act
      const listedKeys = blocks.flatMap(toMessageKeys);

      // Assert
      expect(new Set(Object.keys(sectionMessages))).toEqual(
        new Set(["title", ...listedKeys])
      );
    }
  );
});
