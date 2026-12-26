// A new presentation package from the parts that go into it.

import { posix } from "node:path";
import JSZip from "jszip";

import { isXmlType, OutputTooLargeError } from "./prune.mjs";
import { escapeXml } from "./xml.mjs";

const PACKAGE_NS = "http://schemas.openxmlformats.org/package/2006";
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RELS_TYPE = "application/vnd.openxmlformats-package.relationships+xml";
/** What a chat may be handed back. */
const MAX_OUTPUT_BYTES = 30 * 1024 * 1024;
/** Pictures and media are compressed already. */
const STORED_EXTENSIONS = /\.(png|jpe?g|gif|mp3|mp4|m4a|m4v|xlsx|fntdata)$/i;

const extensionOf = (name) => posix.extname(name).slice(1).toLowerCase();

const toRelationshipsXml = (source, relations) => {
  const entries = relations.map(({ id, fullType, target, isExternal }) => {
    const written = isExternal
      ? target
      : posix.relative(posix.dirname(source), target);
    const mode = isExternal ? ' TargetMode="External"' : "";
    return `<Relationship Id="${escapeXml(id)}" Type="${escapeXml(fullType)}" Target="${escapeXml(written)}"${mode}/>`;
  });
  return `${DECLARATION}<Relationships xmlns="${PACKAGE_NS}/relationships">${entries.join("")}</Relationships>`;
};

const toContentTypesXml = (parts) => {
  const defaults = new Map([
    ["rels", RELS_TYPE],
    ["xml", "application/xml"],
  ]);
  const overrides = [];
  for (const { name, contentType } of parts) {
    const extension = extensionOf(name);
    const known = defaults.get(extension);
    if (!(isXmlType(contentType) || known)) {
      defaults.set(extension, contentType);
    } else if (known !== contentType) {
      overrides.push([name, contentType]);
    }
  }
  const lines = [
    ...Array.from(
      defaults,
      ([extension, type]) =>
        `<Default Extension="${escapeXml(extension)}" ContentType="${escapeXml(type)}"/>`
    ),
    ...overrides.map(
      ([name, type]) =>
        `<Override PartName="/${escapeXml(name)}" ContentType="${escapeXml(type)}"/>`
    ),
  ];
  return `${DECLARATION}<Types xmlns="${PACKAGE_NS}/content-types">${lines.join("")}</Types>`;
};

/** `parts` is a list of `{ name, contentType, bytes, relations }`. */
export const writePackage = async (parts, rootRelations) => {
  const zip = new JSZip();
  const add = (name, data) =>
    zip.file(name, data, {
      compression: STORED_EXTENSIONS.test(name) ? "STORE" : "DEFLATE",
      createFolders: false,
    });
  add("[Content_Types].xml", toContentTypesXml(parts));
  add("_rels/.rels", toRelationshipsXml("", rootRelations));
  for (const { name, bytes, relations } of parts) {
    add(name, bytes);
    if (relations.length > 0) {
      const rels = posix.join(
        posix.dirname(name),
        "_rels",
        `${posix.basename(name)}.rels`
      );
      add(rels, toRelationshipsXml(name, relations));
    }
  }
  const output = await zip.generateAsync({ type: "uint8array" });
  if (output.length > MAX_OUTPUT_BYTES) {
    throw new OutputTooLargeError();
  }
  return output;
};
