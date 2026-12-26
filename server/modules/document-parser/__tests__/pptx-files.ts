// Reading, changing and checking presentations in tests.

import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import JSZip from "jszip";

export type TemplateName =
  | "corporate-4x3.pptx"
  | "dark-16x9.potx"
  | "blank-only.pptx"
  | "two-masters.pptx";

export const TEMPLATE_NAMES: TemplateName[] = [
  "corporate-4x3.pptx",
  "dark-16x9.potx",
  "blank-only.pptx",
  "two-masters.pptx",
];

export const readTemplate = (name: TemplateName): Buffer =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

/** A copy of the file with some of its entries replaced or added. */
export const changeFile = async (
  bytes: Uint8Array,
  change: (zip: JSZip) => Promise<void> | void
): Promise<Buffer> => {
  const zip = await JSZip.loadAsync(bytes);
  await change(zip);
  return await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
};

export const editEntry = async (
  zip: JSZip,
  name: string,
  edit: (text: string) => string
): Promise<void> => {
  const text = (await zip.file(name)?.async("string")) ?? "";
  zip.file(name, edit(text));
};

/** Every XML entry of the file by name. */
export const readEntries = async (
  bytes: Uint8Array
): Promise<Map<string, string>> => {
  const zip = await JSZip.loadAsync(bytes);
  const entries = new Map<string, string>();
  for (const [name, file] of Object.entries(zip.files)) {
    entries.set(name, await file.async("string"));
  }
  return entries;
};

const elementsOf = (xml: string): Element[] =>
  Array.from(
    new DOMParser()
      .parseFromString(xml, "application/xml")
      .getElementsByTagName("*") as unknown as ArrayLike<Element>
  );

const LEADING_SLASH = /^\//;
const RELS_SUFFIX = /\.rels$/;

const RELATIONSHIPS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const countEntries = (bytes: Uint8Array): number => {
  const buffer = Buffer.from(bytes);
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  return buffer.readUInt16LE(end + 10);
};

const readRelations = (
  entries: Map<string, string>,
  part: string
): Map<string, { target: string; isExternal: boolean }> => {
  const rels = part
    ? posix.join(posix.dirname(part), "_rels", `${posix.basename(part)}.rels`)
    : "_rels/.rels";
  return new Map(
    elementsOf(entries.get(rels) ?? "<none/>")
      .filter((element) => element.localName === "Relationship")
      .map((element) => {
        const isExternal = element.getAttribute("TargetMode") === "External";
        const target = element.getAttribute("Target") ?? "";
        return [
          element.getAttribute("Id") ?? "",
          {
            isExternal,
            target: isExternal
              ? target
              : posix
                  .join(posix.dirname(part), target)
                  .replace(LEADING_SLASH, ""),
          },
        ];
      })
  );
};

const isDuplicated = (values: string[]): boolean =>
  new Set(values).size !== values.length;

/** What would make PowerPoint ask to repair the file; empty when nothing. */
export const findIntegrityProblems = async (
  bytes: Uint8Array
): Promise<string[]> => {
  const entries = await readEntries(bytes);
  const problems: string[] = [];
  if (countEntries(bytes) !== entries.size) {
    problems.push("duplicate zip entries");
  }
  const types = elementsOf(entries.get("[Content_Types].xml") ?? "<none/>");
  const typed = (attribute: string): Set<string> =>
    new Set(
      types
        .map((element) => element.getAttribute(attribute))
        .filter((value): value is string => Boolean(value))
        .map((value) => value.replace(LEADING_SLASH, "").toLowerCase())
    );
  const [extensions, overrides] = [typed("Extension"), typed("PartName")];
  const names = new Set([...entries.keys()].map((name) => name.toLowerCase()));
  for (const override of overrides) {
    if (!names.has(override)) {
      problems.push(`type for a missing part ${override}`);
    }
  }
  const sharedIds = new Map<string, string[]>();
  for (const [name, content] of entries) {
    const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    if (!(overrides.has(name.toLowerCase()) || extensions.has(extension))) {
      problems.push(`no content type for ${name}`);
    }
    const isRels = name.endsWith(".rels");
    const part = isRels
      ? name.replace("_rels/", "").replace(RELS_SUFFIX, "")
      : name;
    const relations = readRelations(entries, part);
    if (isRels) {
      for (const { target, isExternal } of relations.values()) {
        if (!(isExternal || names.has(target.toLowerCase()))) {
          problems.push(`${name} points at missing ${target}`);
        }
      }
      continue;
    }
    if (extension !== "xml") {
      continue;
    }
    for (const element of elementsOf(content)) {
      for (const item of Array.from(element.attributes)) {
        if (
          item.namespaceURI === RELATIONSHIPS &&
          item.value &&
          !relations.has(item.value)
        ) {
          problems.push(`${name} refers to unknown ${item.value}`);
        }
      }
      const { localName } = element;
      if (["sldId", "sldMasterId", "sldLayoutId"].includes(localName ?? "")) {
        const kind = localName === "sldId" ? "slide" : "design";
        const id = element.getAttribute("id") ?? "";
        const inRange =
          kind === "slide"
            ? Number(id) >= 256 && Number(id) < 2_147_483_648
            : Number(id) >= 2_147_483_648;
        if (!inRange) {
          problems.push(`${kind} id ${id} is out of range`);
        }
        sharedIds.set(kind, [...(sharedIds.get(kind) ?? []), id]);
      }
    }
    const shapeIds = elementsOf(content)
      .filter((element) => element.localName === "cNvPr")
      .map((element) => element.getAttribute("id") ?? "");
    if (name.startsWith("ppt/slides/") && isDuplicated(shapeIds)) {
      problems.push(`${name} repeats a shape id`);
    }
  }
  for (const [kind, ids] of sharedIds) {
    if (isDuplicated(ids)) {
      problems.push(`${kind} ids repeat`);
    }
  }
  return problems;
};
