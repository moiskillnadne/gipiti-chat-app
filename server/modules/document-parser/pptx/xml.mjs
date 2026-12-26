// XML of an untrusted presentation: decoded, refused when it declares a
// document type, and walked by namespace.

import { DOMParser, XMLSerializer } from "@xmldom/xmldom";

export const NS = {
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  c: "http://schemas.openxmlformats.org/drawingml/2006/chart",
  mc: "http://schemas.openxmlformats.org/markup-compatibility/2006",
  p: "http://schemas.openxmlformats.org/presentationml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
};

/** An honest slide, layout or master is a few hundred kilobytes at most. */
const MAX_PARSED_PART_BYTES = 4 * 1024 * 1024;
const DOCTYPE = /<!DOCTYPE/i;
const ELEMENT_NODE = 1;
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export class PresentationRefusedError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "PresentationRefusedError";
  }
}

const decode = (bytes) => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  return new TextDecoder("utf-8").decode(bytes);
};

/** The text of an XML part, refused with a `<!DOCTYPE`: no entities, ever. */
export const readXmlText = (bytes) => {
  const text = decode(bytes);
  if (DOCTYPE.test(text)) {
    throw new PresentationRefusedError("doctype");
  }
  return text;
};

const refuse = () => {
  throw new PresentationRefusedError("broken xml");
};

const ignore = () => {
  // A warning does not stop the parse.
};

export const parseXmlText = (text) => {
  const document = new DOMParser({
    errorHandler: { warning: ignore, error: refuse, fatalError: refuse },
  }).parseFromString(text, "application/xml");
  return document.documentElement ? document : refuse();
};

export const parseXml = (bytes) => {
  if (bytes.length > MAX_PARSED_PART_BYTES) {
    throw new PresentationRefusedError("part too large");
  }
  return parseXmlText(readXmlText(bytes));
};

export const serializeXml = (document) =>
  Buffer.from(
    `${DECLARATION}${new XMLSerializer().serializeToString(document.documentElement)}`,
    "utf8"
  );

export const escapeXml = (text) =>
  text.replace(
    /[<>&"']/g,
    (character) => `&#${character.charCodeAt(0).toString()};`
  );

const matches = (node, name) => {
  const [prefix, local] = name.split(":");
  return node.localName === local && node.namespaceURI === NS[prefix];
};

export const isNamed = (node, ...names) =>
  node.nodeType === ELEMENT_NODE && names.some((name) => matches(node, name));

/** The child elements, all of them or those of the given names. */
export const childrenOf = (element, ...names) => {
  const found = [];
  for (let node = element?.firstChild; node; node = node.nextSibling) {
    if (
      node.nodeType === ELEMENT_NODE &&
      (names.length === 0 || names.some((name) => matches(node, name)))
    ) {
      found.push(node);
    }
  }
  return found;
};

/** The element at a path of child names, such as `p:cSld`, `p:spTree`. */
export const findPath = (element, ...path) =>
  path.reduce(
    (current, name) => (current ? childrenOf(current, name)[0] : undefined),
    element
  );

/** Every element under `root`, `root` included, without recursion. */
export const descendantsOf = (root) => {
  const found = [];
  const queue = [root];
  while (queue.length > 0) {
    const element = queue.pop();
    found.push(element);
    queue.push(...childrenOf(element).reverse());
  }
  return found;
};

export const attribute = (element, name) =>
  element?.hasAttribute(name) ? element.getAttribute(name) : undefined;

export const relationshipId = (element, name = "id") =>
  element.getAttributeNS(NS.r, name) || undefined;

export const remove = (element) => {
  element.parentNode?.removeChild(element);
};
