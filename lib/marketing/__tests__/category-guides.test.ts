import { describe, expect, it } from "vitest";

import { getCategoryGuide, getGuideModelLinks } from "../category-guides";
import { catalogSections } from "../models-catalog";

describe("category guides", () => {
  it("give the code page a text", () => {
    expect(getCategoryGuide("code")).toBeDefined();
  });

  it("links every model they name to its landing", () => {
    for (const section of catalogSections) {
      const guide = getCategoryGuide(section.id);
      if (!guide) {
        continue;
      }

      expect(getGuideModelLinks(guide)).toHaveLength(guide.models.length);
    }
  });
});
