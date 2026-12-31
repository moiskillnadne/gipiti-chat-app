import { describe, expect, it } from "vitest";

import { modelLandings } from "../model-landings";
import { getLatestLandingDate } from "../model-sitemap-dates";
import { catalogModels } from "../models-catalog";

describe("getLatestLandingDate", () => {
  it("returns the newest date among the listed models' landings", () => {
    const newest = modelLandings.map((landing) => landing.updatedAt).sort();

    expect(getLatestLandingDate(catalogModels)).toBe(newest.at(-1));
  });

  it("returns nothing for an empty list", () => {
    expect(getLatestLandingDate([])).toBeUndefined();
  });
});
