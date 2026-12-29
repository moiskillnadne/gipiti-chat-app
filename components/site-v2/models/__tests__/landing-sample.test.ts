import { describe, expect, it } from "vitest";

import { modelLandings } from "@/lib/marketing/model-landings";

import { findSampleByHref, findSampleByModelId } from "../landing-sample";

describe("landing samples", () => {
  it("gives no picture for a text model", () => {
    expect(findSampleByHref("/models/claude-sonnet-5-6")).toBeUndefined();
  });

  it("takes the hero render of an image model", () => {
    expect(findSampleByModelId("nano-banana-3")?.src).toContain(
      "/model-landings/nano-banana-3/"
    );
  });

  it("has a picture for every image landing", () => {
    const missing = modelLandings.filter(
      (landing) =>
        landing.kind === "image" && !findSampleByHref(`/models/${landing.slug}`)
    );

    expect(missing).toEqual([]);
  });
});
