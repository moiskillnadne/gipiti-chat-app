import { describe, expect, it } from "vitest";

import {
  buildFooterProductLinks,
  buildLandingNavLinks,
  landingCatalogSectionLinks,
} from "../landing-nav-links";
import { catalogSections } from "../models-catalog";

describe("landingCatalogSectionLinks", () => {
  it("links to every catalog section, in catalog order", () => {
    const expectedHrefs = catalogSections.map(
      (section) => `/models/${section.slug}`
    );

    const actualHrefs = landingCatalogSectionLinks.map((link) => link.href);

    expect(actualHrefs).toEqual(expectedHrefs);
  });

  it("gives every link a non-empty label", () => {
    const hasEmptyLabel = landingCatalogSectionLinks.some(
      (link) => link.label.trim() === ""
    );

    expect(hasEmptyLabel).toBe(false);
  });
});

describe("developers links", () => {
  it("puts API right after Models when the section is on", () => {
    const labels = buildLandingNavLinks(true).map((link) => link.label);

    expect(labels.slice(0, 2)).toEqual(["Модели", "API"]);
    expect(buildLandingNavLinks(true)[1]?.href).toBe("/developers");
  });

  it("has no API link while the section is off", () => {
    const hrefs = buildLandingNavLinks(false).map((link) => link.href);
    const footerHrefs = buildFooterProductLinks(false).map((link) => link.href);

    expect(hrefs).not.toContain("/developers");
    expect(footerHrefs).not.toContain("/developers");
  });

  it("adds the footer link when the section is on", () => {
    const footerHrefs = buildFooterProductLinks(true).map((link) => link.href);

    expect(footerHrefs).toContain("/developers");
  });
});
