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
/**
 * The XML parser is quadratic in open namespace declarations and in the
 * attributes of one element, and each element costs it hundreds of bytes. Word
 * and PowerPoint nest a few dozen levels and declare a few dozen prefixes.
 */
const MAX_DEPTH = 128;
const MAX_PREFIXES = 100;
const MAX_ATTRIBUTES = 200;
const MAX_PART_ELEMENTS = 200_000;
/** Of all the parts of one job; the thread ends with the job. */
const MAX_JOB_ELEMENTS = 600_000;
/** An element with hundreds of attributes costs as much as hundreds do. */
const MAX_JOB_ATTRIBUTES = 1_200_000;
const DOCTYPE = /<!DOCTYPE/i;
const ENCODING = /^\uFEFF?<\?xml\s[^>]*?encoding\s*=\s*["']([^"']*)["']/;
const READ_ENCODINGS = new Set(["", "utf-8", "utf-16", "utf-16le", "utf-16be"]);
const PREFIX = /\sxmlns:([^\s=/>]+)/g;
const SPACE = /\s/;
/** Namespaces of "Strict Open XML", which is not read. */
const STRICT = "http://purl.oclc.org/";
const ELEMENT_NODE = 1;
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export class PresentationRefusedError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "PresentationRefusedError";
  }
}

/** The parts of one job are together too much: each may be fine by itself. */
export class JobLimitError extends PresentationRefusedError {
  constructor() {
    super("too many elements in one job");
    this.name = "JobLimitError";
  }
}

const refuse = (reason = "broken xml") => {
  throw new PresentationRefusedError(reason);
};

const decode = (bytes) => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  return new TextDecoder("utf-8").decode(bytes);
};

/**
 * The text of an XML part. Only UTF-8 and UTF-16 with a mark are read, so that
 * nothing hides from the check for `<!DOCTYPE`: no entities, ever.
 */
export const readXmlText = (bytes) => {
  const text = decode(bytes);
  const encoding = ENCODING.exec(text)?.[1].toLowerCase() ?? "";
  if (text.includes("\u0000") || !READ_ENCODINGS.has(encoding)) {
    refuse("encoding");
  }
  if (DOCTYPE.test(text)) {
    refuse("doctype");
  }
  return text;
};

/** The end of a start tag, and how many words it has outside its quotes. */
const scanTag = (text, from) => {
  let quote = "";
  let words = 0;
  let wasSpace = false;
  let at = from;
  for (; at < text.length; at += 1) {
    const character = text[at];
    if (quote) {
      quote = character === quote ? "" : quote;
      continue;
    }
    if (character === ">" || character === "<") {
      break;
    }
    if (character === '"' || character === "'") {
      quote = character;
    }
    const isSpace = SPACE.test(character);
    words += wasSpace && !isSpace && character !== "/" ? 1 : 0;
    wasSpace = isSpace;
  }
  return { end: at, words };
};

const skipPast = (text, from, mark) => {
  const at = text.indexOf(mark, from);
  return at === -1 ? text.length : at + mark.length;
};

const COMMENT_LIKE = [
  ["<!--", "-->"],
  ["<![CDATA[", "]]>"],
  ["<?", "?>"],
];

let jobElements = 0;
let jobAttributes = 0;

/** Refuses a part the parser would take too long or too much memory for. */
const assertModestShape = (text) => {
  const prefixes = new Set();
  let depth = 0;
  let elements = 0;
  let attributes = 0;
  let at = text.indexOf("<");
  while (at !== -1) {
    const comment = COMMENT_LIKE.find(([start]) => text.startsWith(start, at));
    let next;
    if (comment) {
      next = skipPast(text, at + comment[0].length, comment[1]);
    } else if (text[at + 1] === "/") {
      depth -= 1;
      next = at + 2;
    } else {
      const { end, words } = scanTag(text, at + 1);
      for (const [, prefix] of text.slice(at, end).matchAll(PREFIX)) {
        prefixes.add(prefix);
      }
      elements += 1;
      attributes += words;
      depth += text[end - 1] === "/" ? 0 : 1;
      if (
        depth > MAX_DEPTH ||
        words > MAX_ATTRIBUTES ||
        prefixes.size > MAX_PREFIXES ||
        elements > MAX_PART_ELEMENTS
      ) {
        refuse("too complex");
      }
      next = end;
    }
    at = text.indexOf("<", next);
  }
  return { elements, attributes };
};

export const parseXmlText = (text) => {
  // A warning is refused too: the parser guesses where it warns.
  const document = new DOMParser({
    errorHandler: {
      warning: () => refuse(),
      error: () => refuse(),
      fatalError: () => refuse(),
    },
  }).parseFromString(text, "application/xml");
  return document.documentElement ? document : refuse();
};

/** Resolved names, so that no spelling of the namespace gets through. */
const assertNotStrict = (document) => {
  for (const element of descendantsOf(document.documentElement)) {
    const isStrict =
      element.namespaceURI?.startsWith(STRICT) ||
      Array.from(element.attributes).some(
        (item) =>
          item.namespaceURI?.startsWith(STRICT) || item.value.startsWith(STRICT)
      );
    if (isStrict) {
      refuse("strict namespaces");
    }
  }
};

export const parseXml = (bytes) => {
  if (bytes.length > MAX_PARSED_PART_BYTES) {
    refuse("part too large");
  }
  const text = readXmlText(bytes);
  const { elements, attributes } = assertModestShape(text);
  jobElements += elements;
  jobAttributes += attributes;
  if (jobElements > MAX_JOB_ELEMENTS || jobAttributes > MAX_JOB_ATTRIBUTES) {
    throw new JobLimitError();
  }
  const document = parseXmlText(text);
  assertNotStrict(document);
  return document;
};

/** A part of the file we generated ourselves: no limit is for it. */
export const parseOwnXml = (bytes) => parseXmlText(readXmlText(bytes));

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
