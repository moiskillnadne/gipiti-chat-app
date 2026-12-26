// What of a template goes into the new file: the parts reachable over allowed
// relationships, under names of ours, with every XML part written anew from its
// parsed tree and every reference to what was dropped taken out of it.

import {
  fitPart,
  HYPERLINK,
  KINDS,
  PRESENTATION_KINDS,
  REFERENCED_ONLY,
} from "./parts.mjs";
import {
  attribute,
  descendantsOf,
  isNamed,
  NS,
  PresentationRefusedError,
  parseXml,
  remove,
  serializeXml,
} from "./xml.mjs";

/** Pictures, sounds and fonts of the design: more is not a template. */
const MAX_BINARY_BYTES = 25 * 1024 * 1024;
const LINK_SCHEMES = /^(https?:\/\/|mailto:)/i;
/** The one action that only moves between slides. */
const SHOW_JUMP = "ppaction://hlinkshowjump?";
const COMMENT_NODE = 8;
const XML_TYPE = /[/+]xml$/;

/** Where an external address may stand: on a link a reader clicks. */
const LINK_ELEMENTS = ["a:hlinkClick", "a:hlinkHover", "a:hlinkMouseOver"];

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
  "notesMasterIdLst",
  "embeddedFontLst",
  "extLst",
]);

export class TemplateTooLargeError extends Error {
  constructor() {
    super("the template brings too many pictures and media");
    this.name = "TemplateTooLargeError";
  }
}

export class OutputTooLargeError extends Error {
  constructor() {
    super("the presentation would be too large");
    this.name = "OutputTooLargeError";
  }
}

const closest = (element, ...names) => {
  let current = element;
  while (current && !isNamed(current, ...names)) {
    current = current.parentNode;
  }
  return current;
};

const removeAndEmptyList = (element) => {
  const list = element.parentNode;
  remove(element);
  if (LISTS.has(list?.localName) && !list.firstChild) {
    remove(list);
  }
};

/** An extension that adds to a shape, such as the SVG beside a PNG. */
const extensionOf = (element) => {
  let current = element;
  while (
    current &&
    !(current.localName === "ext" && current.getAttribute?.("uri"))
  ) {
    current = current.parentNode;
  }
  return current;
};

/** An embedded object or control: the whole frame, with its fallback. */
const removeObject = (element) => {
  const shape = closest(element, "p:graphicFrame", "p:sp", "p:pic");
  const whole = closest(shape ?? element, "mc:AlternateContent") ?? shape;
  remove(whole ?? element);
};

/** A blip that shows nothing by itself. */
const isEmptyBlip = (blip) =>
  Boolean(blip) && !blip.getAttributeNS(NS.r, "embed");

/** True when a picture goes with the reference. */
const removeReference = (element) => {
  const extension = extensionOf(element);
  if (extension) {
    // An SVG that was all there was of its picture.
    const blip = closest(element, "a:blip");
    removeAndEmptyList(extension);
    if (isEmptyBlip(blip)) {
      removeImage(blip);
      return true;
    }
  } else if (REFERENCE_ELEMENTS.has(element.localName)) {
    removeAndEmptyList(element);
  } else {
    removeObject(element);
  }
  return false;
};

/** A picture whose image is gone: the fill, or the picture that needs one. */
const removeImage = (blip) => {
  const holder =
    closest(blip, "p:pic", "a:buBlip", "p:bg") ??
    closest(blip, "a:blipFill") ??
    blip;
  remove(holder);
};

const isAllowedUse = (element, item, relation) => {
  // Linked content lives outside the file.
  if (!relation || item.localName === "link") {
    return false;
  }
  return (
    !relation.isExternal ||
    (item.localName === "id" && isNamed(element, ...LINK_ELEMENTS))
  );
};

/** Takes out of one element what may not stay; true when a picture went. */
const scrubElement = (element, relations) => {
  if (isNamed(element, "p:controls", "p:custDataLst")) {
    remove(element);
    return false;
  }
  if (isNamed(element, "p:oleObj", "p:control")) {
    removeObject(element);
    return false;
  }
  const action = attribute(element, "action");
  if (action && !action.startsWith(SHOW_JUMP)) {
    remove(element);
    return false;
  }
  const bad = Array.from(element.attributes).filter(
    (item) =>
      item.namespaceURI === NS.r &&
      item.value &&
      !isAllowedUse(element, item, relations.get(item.value))
  );
  if (bad.length === 0) {
    return false;
  }
  if (!isNamed(element, "a:blip")) {
    return removeReference(element);
  }
  for (const item of bad) {
    element.removeAttributeNode(item);
  }
  if (!isEmptyBlip(element)) {
    return false;
  }
  removeImage(element);
  return true;
};

/**
 * Cleans a parsed part against the relationships that may stay. Returns the
 * ids the part still refers to, and whether a picture went.
 */
const scrub = (document, relations) => {
  const byId = new Map(relations.map((relation) => [relation.id, relation]));
  const elements = descendantsOf(document.documentElement);
  let isPictureLost = false;
  for (const element of elements) {
    for (let node = element.firstChild; node; ) {
      const next = node.nextSibling;
      if (node.nodeType === COMMENT_NODE) {
        element.removeChild(node);
      }
      node = next;
    }
    if (element.parentNode && scrubElement(element, byId)) {
      isPictureLost = true;
    }
  }
  const used = new Set();
  for (const element of descendantsOf(document.documentElement)) {
    for (const item of Array.from(element.attributes)) {
      if (item.namespaceURI === NS.r) {
        used.add(item.value);
      }
    }
  }
  return { used, isPictureLost };
};

const isUsed = (used) => (relation) =>
  !REFERENCED_ONLY.has(relation.fullType) || used.has(relation.id);

/**
 * The XML of an edited document with the relationships it still refers to.
 */
export const writeScrubbed = (document, relations) => {
  const { used, isPictureLost } = scrub(document, relations);
  return {
    bytes: serializeXml(document),
    relations: relations.filter(isUsed(used)),
    isPictureLost,
  };
};

/** The relationships of a part that may be followed, with what they lead to. */
const allowedRelations = (pack, source, allowed) => {
  const all = pack.relsOf(source);
  // A part's XML names a relationship by its id: two of one id are a trick.
  if (new Set(all.map(({ id }) => id)).size < all.length) {
    throw new PresentationRefusedError("repeated relationship id");
  }
  return all.flatMap((relation) => {
    if (relation.isExternal) {
      const isLink =
        relation.fullType === HYPERLINK && LINK_SCHEMES.test(relation.target);
      return isLink ? [relation] : [];
    }
    const kind = KINDS.get(relation.fullType);
    const file = relation.target ? pack.get(relation.target) : undefined;
    if (!(kind && file && (!allowed || allowed.has(relation.fullType)))) {
      return [];
    }
    const fitting = fitPart(kind, {
      name: file.name,
      data: file.data,
      contentType: pack.contentTypeOf(file.name),
    });
    return fitting ? [{ ...relation, target: file.name, kind, fitting }] : [];
  });
};

/**
 * The reachable parts of the template, keyed by the name they had in it, and
 * the relationships of the presentation itself, whose bytes are written later.
 */
export const collectParts = ({ pack, part }) => {
  const parts = new Map();
  const presentation = {
    relations: allowedRelations(pack, part, PRESENTATION_KINDS),
  };
  const queue = [...presentation.relations];
  let binaryBytes = 0;
  let isPictureLost = false;
  while (queue.length > 0) {
    const reached = queue.pop();
    if (reached.isExternal || parts.has(reached.target)) {
      continue;
    }
    const file = pack.get(reached.target);
    const relations = allowedRelations(pack, reached.target);
    const entry = { ...reached.fitting, relations, bytes: file.data };
    if (reached.kind.isXml) {
      const { isPictureLost: isLost, ...written } = writeScrubbed(
        parseXml(file.data),
        relations
      );
      isPictureLost ||= isLost;
      Object.assign(entry, written);
    } else {
      entry.relations = [];
      binaryBytes += file.data.length;
      if (binaryBytes > MAX_BINARY_BYTES) {
        throw new TemplateTooLargeError();
      }
    }
    parts.set(reached.target, entry);
    queue.push(...entry.relations);
  }
  if (parts.size === 0) {
    throw new PresentationRefusedError("no design");
  }
  return { parts, presentation, isPictureLost };
};

export const isXmlType = (contentType) => XML_TYPE.test(contentType ?? "");
