// What a presentation offers to build slides on: its size, the layouts of one
// master with their placeholders, and the theme's colours and fonts.

import { readColorMap, readScheme } from "./colors.mjs";
import { backgroundBehind, isDesignOnSlides } from "./decor.mjs";
import { layoutsOf, openPresentation } from "./package.mjs";
import { bounded, inherit, placeholdersOf } from "./placeholders.mjs";
import {
  attribute,
  findPath,
  JobLimitError,
  PresentationRefusedError,
  parseXml,
} from "./xml.mjs";

const EMU_PER_INCH = 914_400;
/** The sizes PowerPoint allows a slide to be. */
const MIN_SLIDE_INCHES = 1;
const MAX_SLIDE_INCHES = 56;
const MAX_LAYOUTS = 60;
const MAX_SLIDES_COUNTED = 500;
const MAX_SLIDES_LOOKED_AT = 20;
const MAX_NAME_LENGTH = 100;
const ACCENTS = [1, 2, 3, 4, 5, 6];
const PLAIN_COLORS = new Set(["FFFFFF"]);

const PLAIN_BODY = { type: "body", idx: null, level: {}, body: {} };

const rootOf = (pack, part) => parseXml(pack.get(part).data).documentElement;

/** How many slides use each layout, and each master through them. */
const countUses = (pack, slides) => {
  const layouts = new Map();
  const masters = new Map();
  const masterOfLayout = new Map();
  for (const slide of slides.slice(0, MAX_SLIDES_COUNTED)) {
    const layout = pack.related(slide, "slideLayout");
    if (!layout) {
      continue;
    }
    const master =
      masterOfLayout.get(layout) ?? pack.related(layout, "slideMaster");
    masterOfLayout.set(layout, master);
    layouts.set(layout, (layouts.get(layout) ?? 0) + 1);
    masters.set(master, (masters.get(master) ?? 0) + 1);
  }
  return { layouts, masters };
};

/** The master most slides use, the first one when none does. */
const chooseMaster = (masters, uses) =>
  masters.reduce((best, master) =>
    (uses.get(master) ?? 0) > (uses.get(best) ?? 0) ? master : best
  );

const describeLayout = ({ root, part, uses }, master, slide) => {
  const override = findPath(root, "p:clrMapOvr", "a:overrideClrMapping");
  const map = override ? readColorMap(override) : master.map;
  const colorOfSlot = (name) =>
    (Object.hasOwn(master.scheme, map[name]) && master.scheme[map[name]]) ||
    "000000";
  const context = {
    scheme: master.scheme,
    map,
    textColor: colorOfSlot("tx1"),
    backgroundColor: colorOfSlot("bg1"),
  };
  return {
    part,
    uses,
    type: (attribute(root, "type") ?? "cust").slice(0, MAX_NAME_LENGTH),
    name: (attribute(findPath(root, "p:cSld"), "name") ?? "").slice(
      0,
      MAX_NAME_LENGTH
    ),
    placeholders: placeholdersOf(root).map((placeholder) =>
      inherit(placeholder, master, context)
    ),
    colors: {
      background: backgroundBehind(root, master.root, slide, context),
      light: context.backgroundColor,
      text: context.textColor,
      // What text of ours takes where the layout has no place for it.
      body: inherit(PLAIN_BODY, master, context).color,
      accents: ACCENTS.map(
        (number) => master.scheme[`accent${number}`] ?? context.textColor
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

/** Only a note depends on the slides: too many of them never refuse a file. */
const hasDesignOnSlides = (pack, { root, layouts, slides, isPlain }) => {
  try {
    return isDesignOnSlides(
      root,
      layouts,
      slides.slice(0, MAX_SLIDES_LOOKED_AT),
      { isPlain, rootOf: (part) => rootOf(pack, part) }
    );
  } catch (error) {
    if (error instanceof JobLimitError) {
      return false;
    }
    throw error;
  }
};

const sizeOf = (presentation) => {
  const size = findPath(presentation, "p:sldSz");
  const inches = (name) =>
    bounded(
      attribute(size, name),
      MIN_SLIDE_INCHES * EMU_PER_INCH,
      MAX_SLIDE_INCHES * EMU_PER_INCH
    );
  const [w, h] = [inches("cx"), inches("cy")];
  if (w === undefined || h === undefined) {
    throw new PresentationRefusedError("no slide size");
  }
  return { w: w / EMU_PER_INCH, h: h / EMU_PER_INCH };
};

export const describeTemplate = (bytes) => {
  const { pack, document, masters, slides } = openPresentation(bytes);
  if (masters.length === 0) {
    throw new PresentationRefusedError("no slide master");
  }
  const slide = sizeOf(document.documentElement);
  const uses = countUses(pack, slides);
  const masterPart = chooseMaster(masters, uses.masters);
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
  const layouts = layoutsOf(pack, masterPart)
    .slice(0, MAX_LAYOUTS)
    .map((part) => ({
      part,
      root: rootOf(pack, part),
      uses: uses.layouts.get(part) ?? 0,
    }));
  const described = layouts.map((layout) =>
    describeLayout(layout, master, slide)
  );
  return {
    slide,
    fonts: {
      major: fontOf(theme, "a:majorFont"),
      minor: fontOf(theme, "a:minorFont"),
    },
    layouts: described,
    isDesignOnSlides: hasDesignOnSlides(pack, {
      root,
      layouts: layouts.map((layout) => layout.root),
      slides,
      isPlain: described.every(({ colors }) =>
        PLAIN_COLORS.has(colors.background)
      ),
    }),
  };
};
