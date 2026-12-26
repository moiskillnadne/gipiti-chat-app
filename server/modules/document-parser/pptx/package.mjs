// The parts of a presentation package, their types and relationships.

import { posix } from "node:path";

import { readPresentationZip } from "../zip-guard.mjs";
import {
  attribute,
  childrenOf,
  findPath,
  PresentationRefusedError,
  parseXml,
  relationshipId,
} from "./xml.mjs";

const MAIN_TYPES =
  /presentationml\.(presentation|template|slideshow)\.main\+xml$/;

const LEADING_SLASH = /^\//;

const relsNameOf = (part) =>
  posix.join(posix.dirname(part), "_rels", `${posix.basename(part)}.rels`);

/** A relationship target as a part name; undefined when it leaves the package. */
const resolveTarget = (source, target) => {
  let decoded = target;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    // Kept as written.
  }
  const joined = decoded.startsWith("/")
    ? posix.normalize(decoded.slice(1))
    : posix.join(posix.dirname(source), decoded);
  return joined.startsWith("..") ? undefined : joined;
};

export const openPackage = (bytes) => {
  const files = readPresentationZip(Buffer.from(bytes));
  const get = (name) => files.get(name.toLowerCase());

  const typesFile = get("[Content_Types].xml");
  if (!typesFile) {
    throw new PresentationRefusedError("no content types");
  }
  const types = parseXml(typesFile.data).documentElement;
  const defaults = new Map();
  const overrides = new Map();
  for (const entry of childrenOf(types)) {
    const type = attribute(entry, "ContentType") ?? "";
    if (entry.localName === "Default") {
      defaults.set((attribute(entry, "Extension") ?? "").toLowerCase(), type);
    } else {
      const name = (attribute(entry, "PartName") ?? "").replace(
        LEADING_SLASH,
        ""
      );
      overrides.set(name.toLowerCase(), type);
    }
  }

  const relsCache = new Map();
  /** `""` stands for the package itself. */
  const relsOf = (source) => {
    const cached = relsCache.get(source);
    if (cached) {
      return cached;
    }
    const file = get(source ? relsNameOf(source) : "_rels/.rels");
    const relations = file
      ? childrenOf(parseXml(file.data).documentElement).map((entry) => {
          const isExternal = attribute(entry, "TargetMode") === "External";
          const target = attribute(entry, "Target") ?? "";
          const fullType = attribute(entry, "Type") ?? "";
          return {
            id: attribute(entry, "Id") ?? "",
            fullType,
            type: fullType.slice(fullType.lastIndexOf("/") + 1),
            isExternal,
            target: isExternal ? target : resolveTarget(source, target),
          };
        })
      : [];
    relsCache.set(source, relations);
    return relations;
  };

  return {
    /** The part with its name as the package writes it. */
    get,
    contentTypeOf: (name) =>
      overrides.get(name.toLowerCase()) ??
      defaults.get(posix.extname(name).slice(1).toLowerCase()),
    relsOf,
    /** The target part of the first relationship of a type, if it exists. */
    related: (source, type) => {
      const found = relsOf(source).find(
        (relation) =>
          relation.type === type &&
          !relation.isExternal &&
          relation.target &&
          get(relation.target)
      );
      return found ? get(found.target).name : undefined;
    },
    partsById: (source) =>
      new Map(
        relsOf(source)
          .filter((relation) => !relation.isExternal && relation.target)
          .filter((relation) => get(relation.target))
          .map((relation) => [relation.id, get(relation.target).name])
      ),
  };
};

/** The presentation part and the order of its masters and slides. */
export const openPresentation = (bytes) => {
  const pack = openPackage(bytes);
  const part = pack.related("", "officeDocument");
  const contentType = part ? pack.contentTypeOf(part) : undefined;
  if (contentType?.includes("macroEnabled")) {
    throw new PresentationRefusedError("macros");
  }
  if (!(contentType && MAIN_TYPES.test(contentType))) {
    throw new PresentationRefusedError("not a presentation");
  }
  const document = parseXml(pack.get(part).data);
  const byId = pack.partsById(part);
  const listOf = (list, item) =>
    childrenOf(findPath(document.documentElement, list), item)
      .map((entry) => byId.get(relationshipId(entry)))
      .filter(Boolean);
  return {
    pack,
    part,
    document,
    masters: listOf("p:sldMasterIdLst", "p:sldMasterId"),
    slides: listOf("p:sldIdLst", "p:sldId"),
  };
};

/** The layouts of a master, in the order it lists them. */
export const layoutsOf = (pack, master) => {
  const byId = pack.partsById(master);
  const root = parseXml(pack.get(master).data).documentElement;
  return childrenOf(findPath(root, "p:sldLayoutIdLst"), "p:sldLayoutId")
    .map((entry) => byId.get(relationshipId(entry)))
    .filter(Boolean);
};
