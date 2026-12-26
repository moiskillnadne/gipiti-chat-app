// The XML of a new slide and of its speaker notes.

import {
  childrenOf,
  descendantsOf,
  escapeXml,
  findPath,
  isNamed,
  NS,
  parseXml,
  parseXmlText,
  serializeXml,
} from "./xml.mjs";

const NAMESPACES = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const TREE_START =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const HEX = /^[0-9A-F]{6}$/;

const backgroundXml = (color) =>
  color && HEX.test(color)
    ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`
    : "";

/** Copies the graphic frames of a generated slide into the new one. */
const addFrames = (slide, frameSource, relationIds) => {
  const tree = findPath(slide.documentElement, "p:cSld", "p:spTree");
  const source = findPath(frameSource.documentElement, "p:cSld", "p:spTree");
  for (const frame of childrenOf(source, "p:graphicFrame")) {
    const copy = slide.importNode(frame, true);
    for (const element of descendantsOf(copy)) {
      const id = element.getAttributeNS(NS.r, "id");
      if (id && relationIds.has(id)) {
        element.setAttributeNS(NS.r, "r:id", relationIds.get(id));
      }
    }
    tree.appendChild(copy);
  }
};

/** Shape ids are unique within a slide, whoever wrote the shape. */
const numberShapes = (slide) => {
  let next = 2;
  for (const element of descendantsOf(slide.documentElement)) {
    if (isNamed(element, "p:cNvPr") && element.getAttribute("id") !== "1") {
      element.setAttribute("id", String(next));
      next += 1;
    }
  }
};

/** How a layout maps the theme's colours its own way, if it does. */
export const colorMapOf = (layoutBytes) =>
  findPath(
    parseXml(layoutBytes).documentElement,
    "p:clrMapOvr",
    "a:overrideClrMapping"
  );

/** The slide follows the colour map of its layout. */
const followColorMap = (slide, override) => {
  if (!override) {
    return;
  }
  const own = findPath(slide.documentElement, "p:clrMapOvr");
  own.removeChild(own.firstChild);
  own.appendChild(slide.importNode(override, true));
};

export const buildSlideXml = ({
  shapes,
  backgroundColor,
  colorMap,
  frameSource,
  relationIds,
}) => {
  const slide = parseXmlText(
    `<p:sld ${NAMESPACES}><p:cSld>${backgroundXml(backgroundColor)}<p:spTree>${TREE_START}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
  if (frameSource) {
    addFrames(slide, frameSource, relationIds);
  }
  followColorMap(slide, colorMap);
  numberShapes(slide);
  return serializeXml(slide);
};

export const buildNotesXml = (notes) => {
  const paragraphs = notes
    .split("\n")
    .map(
      (line) =>
        `<a:p><a:r><a:rPr lang="ru-RU" dirty="0"/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`
    )
    .join("");
  const placeholder = (id, name, type, body) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${type}/></p:nvPr></p:nvSpPr><p:spPr/>${body}</p:sp>`;
  const image = placeholder(2, "Slide Image", 'type="sldImg"', "");
  const text = placeholder(
    3,
    "Notes",
    'type="body" idx="1"',
    `<p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</p:txBody>`
  );
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes ${NAMESPACES}><p:cSld><p:spTree>${TREE_START}${image}${text}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`,
    "utf8"
  );
};
