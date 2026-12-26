// The colours of a theme, as a master's colour map names them.

import { attribute, childrenOf, findPath } from "./xml.mjs";

const HEX = /^[0-9a-f]{6}$/i;
const PRESETS = { black: "000000", white: "FFFFFF" };
const DEFAULT_MAP = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };

const literalOf = (element) => {
  const value =
    element.localName === "sysClr"
      ? attribute(element, "lastClr")
      : attribute(element, "val");
  if (element.localName === "prstClr") {
    return PRESETS[value];
  }
  return value && HEX.test(value) ? value.toUpperCase() : undefined;
};

/** `{ dk1: "000000", ... }` of the theme's colour scheme. */
export const readScheme = (theme) =>
  Object.fromEntries(
    childrenOf(findPath(theme, "a:themeElements", "a:clrScheme")).map(
      (slot) => [
        slot.localName,
        literalOf(childrenOf(slot)[0] ?? slot) ?? "000000",
      ]
    )
  );

export const readColorMap = (element) => ({
  ...DEFAULT_MAP,
  ...Object.fromEntries(
    Object.keys(DEFAULT_MAP)
      .filter((name) => element?.hasAttribute(name))
      .map((name) => [name, element.getAttribute(name)])
  ),
});

const shade = (color, element) => {
  const share = (name, fallback) => {
    const value = Number(attribute(findPath(element, name), "val"));
    return Number.isFinite(value) ? value / 100_000 : fallback;
  };
  const scale = share("a:lumMod", 1);
  const offset = share("a:lumOff", 0);
  return [0, 2, 4]
    .map((at) => Number.parseInt(color.slice(at, at + 2), 16))
    .map((channel) =>
      Math.round(Math.min(255, Math.max(0, channel * scale + 255 * offset)))
        .toString(16)
        .padStart(2, "0")
    )
    .join("")
    .toUpperCase();
};

/** The colour of the first colour element under `parent`, if it can be told. */
export const colorOf = (parent, { scheme, map }) => {
  const element = childrenOf(parent).find((child) =>
    child.localName?.endsWith("Clr")
  );
  if (!element) {
    return;
  }
  const value = attribute(element, "val") ?? "";
  const color =
    element.localName === "schemeClr"
      ? scheme[map[value] ?? value]
      : literalOf(element);
  return color ? shade(color, element) : undefined;
};

/** A plain approximation of a slide background; undefined for a picture. */
export const backgroundOf = (root, context) => {
  const background = findPath(root, "p:cSld", "p:bg");
  if (!background) {
    return;
  }
  const reference = findPath(background, "p:bgRef");
  if (reference) {
    return { color: colorOf(reference, context) };
  }
  const properties = findPath(background, "p:bgPr");
  const gradientStop = findPath(properties, "a:gradFill", "a:gsLst", "a:gs");
  return {
    color: colorOf(
      findPath(properties, "a:solidFill") ?? gradientStop,
      context
    ),
  };
};
