// The placeholders of a layout or master and what their text inherits. All
// that leaves here is a number within bounds, a known word or a hex colour.

import { colorOf } from "./colors.mjs";
import { attribute, childrenOf, findPath } from "./xml.mjs";

const EMU_PER_INCH = 914_400;
const MAX_PLACEHOLDERS = 30;
const MAX_INCHES = 500;
const MAX_IDX = 4_294_967_295;
const DEFAULT_FONT_SIZE = 18;
const DEFAULT_INSETS = { l: 91_440, t: 45_720, r: 91_440, b: 45_720 };
const TITLE_TYPES = new Set(["title", "ctrTitle"]);
/** Placeholder types that take their text style from the body of the master. */
const BODY_TYPES = new Set(["body", "obj", "subTitle", "tbl", "chart", "pic"]);
const KNOWN_TYPES = new Set([
  ...TITLE_TYPES,
  ...BODY_TYPES,
  "clipArt",
  "dgm",
  "media",
  "dt",
  "ftr",
  "hdr",
  "sldNum",
  "sldImg",
]);

/** A number read from a file, or undefined when it is not one in range. */
export const bounded = (value, min, max) => {
  const number = value === undefined ? Number.NaN : Number(value);
  return Number.isFinite(number) && number >= min && number <= max
    ? number
    : undefined;
};

const defined = (entries) =>
  Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value !== undefined)
  );

export const rectOf = (shape) => {
  const transform =
    findPath(shape, "p:spPr", "a:xfrm") ?? findPath(shape, "p:xfrm");
  const offset = findPath(transform, "a:off");
  const extent = findPath(transform, "a:ext");
  if (!(offset && extent)) {
    return;
  }
  const inches = (element, name, min) => {
    const emu = bounded(
      attribute(element, name),
      min * EMU_PER_INCH,
      MAX_INCHES * EMU_PER_INCH
    );
    return emu === undefined ? undefined : emu / EMU_PER_INCH;
  };
  const rect = {
    x: inches(offset, "x", -MAX_INCHES),
    y: inches(offset, "y", -MAX_INCHES),
    w: inches(extent, "cx", 0),
    h: inches(extent, "cy", 0),
  };
  const isWhole = Object.values(rect).every((value) => value !== undefined);
  return isWhole && rect.w > 0 && rect.h > 0 ? rect : undefined;
};

/** `a:spcPct` as a share of a line, `a:spcPts` in points. */
const spacingOf = (element) => {
  const share = bounded(
    attribute(findPath(element, "a:spcPct"), "val"),
    0,
    300_000
  );
  const points = bounded(
    attribute(findPath(element, "a:spcPts"), "val"),
    0,
    20_000
  );
  if (share !== undefined) {
    return { share: share / 100_000 };
  }
  return points === undefined ? undefined : { points: points / 100 };
};

/** A marker larger than its text makes the line it stands on taller. */
const bulletScaleOf = (level) => {
  if (findPath(level, "a:buNone")) {
    return 1;
  }
  const share = bounded(
    attribute(findPath(level, "a:buSzPct"), "val"),
    25_000,
    400_000
  );
  return share === undefined ? undefined : share / 100_000;
};

/** What the first level of a list style says; nothing about the rest. */
const levelOf = (listStyle) => {
  const level = findPath(listStyle, "a:lvl1pPr");
  const run = findPath(level, "a:defRPr");
  const size = bounded(attribute(run, "sz"), 100, 40_000);
  const margin = bounded(attribute(level, "marL"), 0, 10 * EMU_PER_INCH);
  const fill = findPath(run, "a:solidFill");
  return defined({
    fontSize: size === undefined ? undefined : size / 100,
    isCaps:
      run && attribute(run, "cap")
        ? run.getAttribute("cap") === "all"
        : undefined,
    fill: fill ?? undefined,
    lineSpacing: spacingOf(findPath(level, "a:lnSpc")),
    spaceBefore: spacingOf(findPath(level, "a:spcBef")),
    spaceAfter: spacingOf(findPath(level, "a:spcAft")),
    bulletScale: bulletScaleOf(level),
    indent: margin === undefined ? undefined : margin / EMU_PER_INCH,
  });
};

const bodyOf = (textBody) => {
  const properties = findPath(textBody, "a:bodyPr");
  const scale = bounded(
    attribute(findPath(properties, "a:normAutofit"), "fontScale"),
    25_000,
    100_000
  );
  const inset = (side) =>
    bounded(attribute(properties, `${side}Ins`), 0, 10 * EMU_PER_INCH);
  const direction = attribute(properties, "vert");
  return defined({
    l: inset("l"),
    t: inset("t"),
    r: inset("r"),
    b: inset("b"),
    fontScale: scale === undefined ? undefined : scale / 100_000,
    isVertical: direction === undefined ? undefined : direction !== "horz",
  });
};

/** The placeholders of a part, as far as the part itself says. */
export const placeholdersOf = (root) =>
  childrenOf(
    findPath(root, "p:cSld", "p:spTree"),
    "p:sp",
    "p:pic",
    "p:graphicFrame"
  )
    .flatMap((shape) => {
      const properties = childrenOf(shape).find((child) =>
        child.localName?.startsWith("nv")
      );
      const element = findPath(properties, "p:nvPr", "p:ph");
      const type = element ? (attribute(element, "type") ?? "obj") : undefined;
      if (!KNOWN_TYPES.has(type)) {
        return [];
      }
      const idx = bounded(attribute(element, "idx"), 0, MAX_IDX);
      const textBody = findPath(shape, "p:txBody");
      return [
        {
          type,
          idx: idx !== undefined && Number.isInteger(idx) ? idx : null,
          isUpright: attribute(element, "orient") === "vert",
          rect: rectOf(shape),
          level: levelOf(findPath(textBody, "a:lstStyle")),
          body: bodyOf(textBody),
        },
      ];
    })
    .slice(0, MAX_PLACEHOLDERS);

const styleNameOf = (type) => {
  if (TITLE_TYPES.has(type)) {
    return "p:titleStyle";
  }
  return BODY_TYPES.has(type) ? "p:bodyStyle" : "p:otherStyle";
};

const parentOf = ({ type, idx }, master) => {
  const kind = TITLE_TYPES.has(type) ? "title" : "body";
  return (
    master.placeholders.find(
      (candidate) => candidate.type === type && candidate.idx === idx
    ) ??
    master.placeholders.find((candidate) => candidate.type === type) ??
    (BODY_TYPES.has(type) || TITLE_TYPES.has(type)
      ? master.placeholders.find((candidate) => candidate.type === kind)
      : undefined)
  );
};

/** A layout placeholder with what it inherits from the master. */
export const inherit = (placeholder, master, context) => {
  const { type, idx } = placeholder;
  const parent = parentOf(placeholder, master);
  const level = {
    fontSize: DEFAULT_FONT_SIZE,
    isCaps: false,
    ...levelOf(findPath(master.textStyles, styleNameOf(type))),
    ...parent?.level,
    ...placeholder.level,
  };
  const body = { ...DEFAULT_INSETS, ...parent?.body, ...placeholder.body };
  const { fill, ...style } = level;
  return {
    ...style,
    type,
    idx,
    rect: placeholder.rect ?? parent?.rect ?? null,
    color: (fill && colorOf(fill, context)) || context.textColor,
    inset: {
      w: (body.l + body.r) / EMU_PER_INCH,
      h: (body.t + body.b) / EMU_PER_INCH,
    },
    fontScale: body.fontScale ?? 1,
    isVertical: placeholder.isUpright || Boolean(body.isVertical),
  };
};
