// What of a template goes into the new file: the parts reachable over allowed
// relationships, with every reference to a dropped one taken out of the XML.

import {
  attribute,
  descendantsOf,
  isNamed,
  NS,
  parseXml,
  readXmlText,
  remove,
  serializeXml,
} from "./xml.mjs";

/** Of the presentation itself. Its old slides are not among them. */
const PRESENTATION_RELATIONS = new Set([
  "slideMaster",
  "notesMaster",
  "theme",
  "tableStyles",
  "font",
]);

/** Of every other part: design and media, nothing executable or personal. */
const PART_RELATIONS = new Set([
  "slideMaster",
  "slideLayout",
  "theme",
  "themeOverride",
  "image",
  "hdphoto",
  "media",
  "video",
  "audio",
  "font",
  "chart",
  "chartStyle",
  "chartColorStyle",
  "chartUserShapes",
  "diagramData",
  "diagramLayout",
  "diagramQuickStyle",
  "diagramColors",
  "diagramDrawing",
]);

const LINK_SCHEMES = /^(https?:\/\/|mailto:)/i;
const ACTIVE_ACTIONS = /^ppaction:\/\/(program|macro|ole)/i;
const XML_TYPE = /[/+]xml$/;
const FORBIDDEN_TYPE = /macroEnabled|vbaProject|activeX|oleObject/i;

/** Elements that are only the reference: they go, their parent stays. */
const REFERENCE_ELEMENTS = new Set([
  "hlinkClick",
  "hlinkHover",
  "hlinkMouseOver",
  "videoFile",
  "audioFile",
  "quickTimeFile",
  "wavAudioFile",
  "snd",
  "externalData",
  "userShapes",
  "custData",
  "tags",
  "legacyDrawing",
  "legacyDrawingHF",
  "sldMasterId",
  "sldLayoutId",
  "notesMasterId",
  "regular",
  "bold",
  "italic",
  "boldItalic",
]);

/** Lists the schema does not allow to be empty. */
const LISTS = new Set([
  "custDataLst",
  "controls",
  "notesMasterIdLst",
  "embeddedFontLst",
]);

const closest = (element, ...names) => {
  let current = element;
  while (current && !isNamed(current, ...names)) {
    current = current.parentNode;
  }
  return current;
};

const removeReference = (element) => {
  if (REFERENCE_ELEMENTS.has(element.localName)) {
    const list = element.parentNode;
    remove(element);
    if (LISTS.has(list?.localName) && !list.firstChild) {
      remove(list);
    }
    return;
  }
  // An embedded object: the whole frame, with its fallback picture.
  const shape = closest(element, "p:graphicFrame", "p:sp", "p:pic");
  const whole = closest(shape, "mc:AlternateContent") ?? shape;
  remove(whole ?? element);
};

/** A picture whose image is gone: the fill, or the picture that needs one. */
const removeImage = (blip) => {
  const holder =
    closest(blip, "p:pic", "a:buBlip", "p:bg") ??
    closest(blip, "a:blipFill") ??
    blip;
  remove(holder);
};

/** Takes out what points at a relationship that is not kept. */
const scrub = (document, keptIds) => {
  let isChanged = false;
  for (const element of descendantsOf(document.documentElement)) {
    if (!element.parentNode) {
      continue;
    }
    if (ACTIVE_ACTIONS.test(attribute(element, "action") ?? "")) {
      remove(element);
      isChanged = true;
      continue;
    }
    if (isNamed(element, "p:controls", "p:custDataLst")) {
      remove(element);
      isChanged = true;
      continue;
    }
    const dead = Array.from(element.attributes).filter(
      (item) =>
        item.namespaceURI === NS.r && item.value && !keptIds.has(item.value)
    );
    if (dead.length === 0) {
      continue;
    }
    isChanged = true;
    if (!isNamed(element, "a:blip")) {
      removeReference(element);
    } else if (dead.some((item) => item.localName === "embed")) {
      removeImage(element);
    } else {
      for (const item of dead) {
        element.removeAttributeNode(item);
      }
      if (!element.getAttributeNS(NS.r, "embed")) {
        removeImage(element);
      }
    }
  }
  return isChanged;
};

const isKept = (pack, relation, allowed) => {
  if (relation.isExternal) {
    return relation.type === "hyperlink" && LINK_SCHEMES.test(relation.target);
  }
  return (
    allowed.has(relation.type) &&
    Boolean(relation.target) &&
    Boolean(pack.get(relation.target)) &&
    !FORBIDDEN_TYPE.test(pack.contentTypeOf(relation.target) ?? "")
  );
};

export const isXmlType = (contentType) => XML_TYPE.test(contentType ?? "");

/** An edited document with every reference to a dropped relationship gone. */
export const scrubbedBytes = (document, relations) => {
  scrub(document, new Set(relations.map((relation) => relation.id)));
  return serializeXml(document);
};

/** The bytes of a part as they go into the new file: untouched unless a
 * reference had to be removed. */
const toPartBytes = (file, contentType, relations) => {
  if (!isXmlType(contentType)) {
    return file.data;
  }
  const text = readXmlText(file.data);
  if (relations.length === 0 && !text.includes("relationships")) {
    return file.data;
  }
  const parsed = parseXml(file.data);
  return scrub(parsed, new Set(relations.map((relation) => relation.id)))
    ? serializeXml(parsed)
    : file.data;
};

/**
 * The reachable parts of the template by name. The presentation's own bytes
 * are left out: they are written once the new slides are in it.
 */
export const collectParts = ({ pack, part }) => {
  const parts = new Map();
  const queue = [part];
  while (queue.length > 0) {
    const name = queue.pop();
    if (parts.has(name.toLowerCase())) {
      continue;
    }
    const isPresentation = name === part;
    const allowed = isPresentation ? PRESENTATION_RELATIONS : PART_RELATIONS;
    const relations = pack
      .relsOf(name)
      .filter((relation) => isKept(pack, relation, allowed))
      .map((relation) =>
        relation.isExternal
          ? relation
          : { ...relation, target: pack.get(relation.target).name }
      );
    const contentType = pack.contentTypeOf(name);
    parts.set(name.toLowerCase(), {
      name,
      contentType,
      relations,
      bytes: isPresentation
        ? undefined
        : toPartBytes(pack.get(name), contentType, relations),
    });
    for (const relation of relations) {
      if (!relation.isExternal) {
        queue.push(relation.target);
      }
    }
  }
  return parts;
};
