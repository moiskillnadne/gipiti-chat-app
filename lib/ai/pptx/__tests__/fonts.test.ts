import { describe, expect, it } from "vitest";

import { CHECKED_FONT_NAMES, resolveFont } from "../fonts";

describe("resolveFont", () => {
  it("uses Arial when no font is named", () => {
    for (const name of [undefined, "", "  ", "<>\"'&"]) {
      expect(resolveFont(name)).toEqual({
        name: "Arial",
        widthFactor: 1,
        isChecked: true,
      });
    }
  });

  it("knows the checked fonts in any case", () => {
    expect(resolveFont("  georgia ")).toMatchObject({
      name: "Georgia",
      isChecked: true,
    });
    for (const name of CHECKED_FONT_NAMES) {
      expect(resolveFont(name).widthFactor).toBeGreaterThanOrEqual(1);
    }
  });

  it("takes any other font as wider than the checked ones", () => {
    const font = resolveFont("Comic Sans MS");

    expect(font).toMatchObject({ name: "Comic Sans MS", isChecked: false });
    for (const name of CHECKED_FONT_NAMES) {
      expect(font.widthFactor).toBeGreaterThan(resolveFont(name).widthFactor);
    }
  });

  it("keeps markup, control characters and length out of the XML", () => {
    const { name } = resolveFont(`+Bad"/><a:x font\u0000\n${"z".repeat(200)}`);

    for (const character of ["<", ">", "&", '"', "'", "+", "\u0000", "\n"]) {
      expect(name).not.toContain(character);
    }
    expect(name.length).toBeLessThanOrEqual(64);
  });
});
