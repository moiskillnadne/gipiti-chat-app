import { describe, expect, it } from "vitest";
import {
  getParentView,
  getViewDirection,
} from "@/lib/model-picker/picker-view";

describe("getParentView", () => {
  it("leads from old versions through all models to the first screen", () => {
    expect(getParentView("old")).toBe("all");
    expect(getParentView("all")).toBe("home");
    expect(getParentView("home")).toBeNull();
  });

  it("leads from every setting screen to the first screen", () => {
    const settingViews = [
      "thinking",
      "aspectRatio",
      "quality",
      "duration",
      "resolution",
      "mode",
    ] as const;

    expect(settingViews.map(getParentView)).toEqual(
      settingViews.map(() => "home")
    );
  });
});

describe("getViewDirection", () => {
  it("is forward when going deeper", () => {
    expect(getViewDirection("home", "all")).toBe(1);
    expect(getViewDirection("all", "old")).toBe(1);
    expect(getViewDirection("home", "thinking")).toBe(1);
  });

  it("is backward when going up", () => {
    expect(getViewDirection("old", "all")).toBe(-1);
    expect(getViewDirection("quality", "home")).toBe(-1);
    expect(getViewDirection("old", "home")).toBe(-1);
  });
});
