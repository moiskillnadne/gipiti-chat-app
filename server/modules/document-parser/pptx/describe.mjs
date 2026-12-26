// What a presentation offers to build slides on: its size, the layouts of one
// master with their placeholders, and the theme's colours and fonts.

import { backgroundOf, readColorMap, readScheme } from "./colors.mjs";
import { layoutsOf, openPresentation } from "./package.mjs";
import {
  attribute,
  childrenOf,
  findPath,
  PresentationRefusedError,
  parseXml,
} from "./xml.mjs";

const EMU_PER_INCH = 914_400;
const MAX_LAYOUTS = 60;
const MAX_PLACEHOLDERS = 30;
const MAX_SLIDES_COUNTED = 500;
const MAX_NAME_LENGTH = 100;
const DEFAULT_FONT_SIZE = 18;
const TITLE_TYPES = new Set(["title", "ctrTitle"]);
/** Placeholder types that take their text style from the body of the master. */
const BODY_TYPES = new Set(["body", "obj", "subTitle", "tbl", "chart", "pic"]);
const ACCENTS = [1, 2, 3, 4, 5, 6];

const rootOf = (pack, part) => parseXml(pack.get(part).data).documentElement;

/** The master most slides use, the first one when none does. */
const chooseMaster = (pack, masters, slides) => {
  const masterOfLayout = new Map();
  const uses = new Map(masters.map((master) => [master, 0]));
  for (const slide of slides.slice(0, MAX_SLIDES_COUNTED)) {
    const layout = pack.related(slide, "slideLayout");
    if (!layout) {
      continue;
    }
    const master =
      masterOfLayout.get(layout) ?? pack.related(layout, "slideMaster");
    masterOfLayout.set(layout, master);
    if (uses.has(master)) {
      uses.set(master, uses.get(master) + 1);
    }
  }
  return masters.reduce((best, master) =>
    uses.get(master) > uses.get(best) ? master : best
  );
};

const rectOf = (shape) => {
  const transform =
    findPath(shape, "p:spPr", "a:xfrm") ?? findPath(shape, "p:xfrm");
  const offset = findPath(transform, "a:off");
  const extent = findPath(transform, "a:ext");
  if (!(offset && extent)) {
    return;
  }
  const [x, y, w, h] = [
    attribute(offset, "x"),
    attribute(offset, "y"),
    attribute(extent, "cx"),
    attribute(extent, "cy"),
  ].map((value) => Number(value) / EMU_PER_INCH);
  return [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0
    ? { x, y, w, h }
    : undefined;
};

/** The first level's size, caps and alignment, as far as a list style says. */
const styleOf = (listStyle) => {
  const level = findPath(listStyle, "a:lvl1pPr");
  const run = findPath(level, "a:defRPr");
  const size = Number(attribute(run, "sz")) / 100;
  return {
    ...(size > 0 ? { fontSize: size } : {}),
    ...(attribute(run, "cap")
      ? { isCaps: attribute(run, "cap") === "all" }
      : {}),
  };
};

const placeholdersOf = (root) =>
  childrenOf(
    findPath(root, "p:cSld", "p:spTree"),
    "p:sp",
    "p:pic",
    "p:graphicFrame"
  ).flatMap((shape) => {
    const properties = childrenOf(shape).find((child) =>
      child.localName?.startsWith("nv")
    );
    const element = findPath(properties, "p:nvPr", "p:ph");
    if (!element) {
      return [];
    }
    const idx = Number(attribute(element, "idx"));
    return [
      {
        type: attribute(element, "type") ?? "obj",
        idx: Number.isInteger(idx) && idx >= 0 ? idx : null,
        rect: rectOf(shape),
        style: styleOf(findPath(shape, "p:txBody", "a:lstStyle")),
      },
    ];
  });

const styleNameOf = (type) => {
  if (TITLE_TYPES.has(type)) {
    return "p:titleStyle";
  }
  return BODY_TYPES.has(type) ? "p:bodyStyle" : "p:otherStyle";
};

/** A layout placeholder with what it inherits from the master. */
const inherit = (placeholder, master) => {
  const { type, idx } = placeholder;
  const kind = TITLE_TYPES.has(type) ? "title" : "body";
  const parent =
    master.placeholders.find(
      (candidate) => candidate.type === type && candidate.idx === idx
    ) ??
    master.placeholders.find((candidate) => candidate.type === type) ??
    (BODY_TYPES.has(type) || TITLE_TYPES.has(type)
      ? master.placeholders.find((candidate) => candidate.type === kind)
      : undefined);
  const style = {
    fontSize: DEFAULT_FONT_SIZE,
    isCaps: false,
    ...styleOf(findPath(master.textStyles, styleNameOf(type))),
    ...parent?.style,
    ...placeholder.style,
  };
  return {
    type,
    idx,
    rect: placeholder.rect ?? parent?.rect ?? null,
    ...style,
  };
};

const describeLayout = (pack, part, master) => {
  const root = rootOf(pack, part);
  const override = findPath(root, "p:clrMapOvr", "a:overrideClrMapping");
  const context = {
    scheme: master.scheme,
    map: override ? readColorMap(override) : master.map,
  };
  const colorOfSlot = (name) => context.scheme[context.map[name]] ?? "000000";
  const background =
    backgroundOf(root, context) ?? backgroundOf(master.root, context);
  return {
    part,
    type: attribute(root, "type") ?? "cust",
    name: (attribute(findPath(root, "p:cSld"), "name") ?? "").slice(
      0,
      MAX_NAME_LENGTH
    ),
    placeholders: placeholdersOf(root)
      .slice(0, MAX_PLACEHOLDERS)
      .map((placeholder) => inherit(placeholder, master)),
    colors: {
      background: background?.color ?? colorOfSlot("bg1"),
      light: colorOfSlot("bg1"),
      text: colorOfSlot("tx1"),
      accents: ACCENTS.map(
        (number) => context.scheme[`accent${number}`] ?? colorOfSlot("tx1")
      ),
    },
  };
};

const fontOf = (theme, name) =>
  (
    attribute(
      findPath(theme, "a:themeElements", "a:fontScheme", name, "a:latin"),
      "typeface"
    ) || "Arial"
  ).slice(0, MAX_NAME_LENGTH);

export const describeTemplate = (bytes) => {
  const { pack, document, masters, slides } = openPresentation(bytes);
  if (masters.length === 0) {
    throw new PresentationRefusedError("no slide master");
  }
  const masterPart = chooseMaster(pack, masters, slides);
  const root = rootOf(pack, masterPart);
  const themePart = pack.related(masterPart, "theme");
  if (!themePart) {
    throw new PresentationRefusedError("no theme");
  }
  const theme = rootOf(pack, themePart);
  const master = {
    root,
    scheme: readScheme(theme),
    map: readColorMap(findPath(root, "p:clrMap")),
    placeholders: placeholdersOf(root),
    textStyles: findPath(root, "p:txStyles"),
  };
  const size = findPath(document.documentElement, "p:sldSz");
  const w = Number(attribute(size, "cx")) / EMU_PER_INCH;
  const h = Number(attribute(size, "cy")) / EMU_PER_INCH;
  if (!(w >= 1 && h >= 1)) {
    throw new PresentationRefusedError("no slide size");
  }
  return {
    slide: { w, h },
    fonts: {
      major: fontOf(theme, "a:majorFont"),
      minor: fontOf(theme, "a:minorFont"),
    },
    layouts: layoutsOf(pack, masterPart)
      .slice(0, MAX_LAYOUTS)
      .map((part) => describeLayout(pack, part, master)),
  };
};
