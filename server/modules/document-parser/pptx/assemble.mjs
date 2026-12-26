// New slides on the design of a template. The template's own slides and all
// that only they used are left behind. `job.generated` is our own file, made by
// pptxgenjs: it gives the tables, the charts and a notes master.

import { layoutsOf, openPackage, openPresentation } from "./package.mjs";
import { writePackage } from "./package-writer.mjs";
import { KINDS } from "./parts.mjs";
import { collectParts, writeScrubbed } from "./prune.mjs";
import { buildNotesXml, buildSlideXml, colorMapOf } from "./slide-parts.mjs";
import {
  childrenOf,
  escapeXml,
  findPath,
  isNamed,
  NS,
  PresentationRefusedError,
  parseOwnXml,
  remove,
} from "./xml.mjs";

const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.presentationml";
const MAIN_TYPE = `${TYPE}.presentation.main+xml`;
const SLIDE_TYPE = `${TYPE}.slide+xml`;
const NOTES_TYPE = `${TYPE}.notesSlide+xml`;
const FIRST_SLIDE_ID = 256;

/** Parts of the presentation that name old slides or say who made the file. */
const DROPPED_ELEMENTS = [
  "p:sldIdLst",
  "p:handoutMasterIdLst",
  "p:custShowLst",
  "p:photoAlbum",
  "p:custDataLst",
  "p:smartTags",
  "p:modifyVerifier",
  "p:extLst",
];

const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MEDIA_TYPES = { png: "image/png", jpeg: "image/jpeg" };

const relation = (id, type, target) => ({
  id,
  type,
  fullType: `${OFFICE}/relationships/${type}`,
  isExternal: false,
  target,
});

/**
 * Gives a part a name nothing else has, compared without case: the number
 * goes where the pattern has `#`.
 */
const createAdder = () => {
  const taken = new Set();
  const added = [];
  const name = (pattern, part) => {
    let number = 1;
    let candidate = pattern.replace("#", number);
    while (taken.has(candidate.toLowerCase())) {
      if (!pattern.includes("#")) {
        throw new PresentationRefusedError("name taken");
      }
      number += 1;
      candidate = pattern.replace("#", number);
    }
    taken.add(candidate.toLowerCase());
    const entry = Object.assign(part, { name: candidate });
    entry.relations ??= [];
    added.push(entry);
    return entry;
  };
  return { add: name, parts: added };
};

/** Ids that none of the relationships has: they are looked up in one set. */
const createIdMaker = (relations) => {
  const taken = new Set(relations.map(({ id }) => id));
  const last = new Map();
  return (prefix) => {
    let number = (last.get(prefix) ?? 0) + 1;
    while (taken.has(`${prefix}${number}`)) {
      number += 1;
    }
    last.set(prefix, number);
    return `${prefix}${number}`;
  };
};

const toId = (document, name, attributes) => {
  const element = document.createElementNS(NS.p, `p:${name}`);
  for (const [key, value] of Object.entries(attributes)) {
    if (key === "r:id") {
      element.setAttributeNS(NS.r, key, value);
    } else {
      element.setAttribute(key, value);
    }
  }
  return element;
};

/** Copies a part of our own generated file. */
const copyPart = ({ generated, add }, source, { pattern, contentType }) =>
  add(pattern, { contentType, bytes: generated.get(source).data });

const copyKind = (context, source, type) =>
  copyPart(context, source, KINDS.get(`${OFFICE}/relationships/${type}`));

const copyChart = (generated, source, add) => {
  const chart = copyKind({ generated, add }, source, "chart");
  chart.relations = generated
    .relsOf(source)
    .filter((item) => item.type === "package" && generated.get(item.target))
    .map((item) => {
      const workbook = copyPart({ generated, add }, item.target, {
        pattern: "ppt/embeddings/Microsoft_Excel_Worksheet#.xlsx",
        contentType: XLSX_TYPE,
      });
      return { ...item, target: workbook.name };
    });
  return chart;
};

/** Our own notes master with its theme, for a template that has none. */
const addOwnNotesMaster = ({ presentation, generated, add, nextId }) => {
  const source = "ppt/notesMasters/notesMaster1.xml";
  if (!generated.get(source)) {
    throw new PresentationRefusedError("no notes master");
  }
  const master = copyKind({ generated, add }, source, "notesMaster");
  const themeSource = generated.related(source, "theme");
  if (themeSource) {
    const theme = copyKind({ generated, add }, themeSource, "theme");
    master.relations = [relation("rId1", "theme", theme.name)];
  }
  const id = nextId("gn");
  const added = relation(id, "notesMaster", master.name);
  presentation.relations.push(added);
  return added;
};

/** The notes master slides refer to: the template's, or else ours. */
const findNotesMaster = (context) => {
  const { presentation } = context;
  const used =
    presentation.relations.find((item) => item.type === "notesMaster") ??
    addOwnNotesMaster(context);
  // Some writers leave the list out; PowerPoint wants it.
  const { document } = presentation;
  const root = document.documentElement;
  const list = findPath(root, "p:notesMasterIdLst");
  if (list) {
    remove(list);
  }
  const created = toId(document, "notesMasterIdLst", {});
  created.appendChild(toId(document, "notesMasterId", { "r:id": used.id }));
  const after = findPath(root, "p:sldMasterIdLst");
  root.insertBefore(created, after.nextSibling);
  return used.target;
};

const addSlide = (slide, context) => {
  const { generated, add, layouts, colorMapFor, notesMaster } = context;
  const layout = layouts.get(slide.layout);
  if (!layout) {
    throw new PresentationRefusedError("unknown layout");
  }
  const part = add("ppt/slides/slide#.xml", { contentType: SLIDE_TYPE });
  part.relations = [relation("rId1", "slideLayout", layout.name)];
  for (const image of slide.images) {
    const media = add(`ppt/media/image#.${image.extension}`, {
      contentType: MEDIA_TYPES[image.extension],
      bytes: image.data,
    });
    part.relations.push(relation(image.id, "image", media.name));
  }
  const relationIds = new Map();
  let frameSource;
  if (slide.frameSlide) {
    const source = `ppt/slides/slide${slide.frameSlide}.xml`;
    frameSource = parseOwnXml(generated.get(source).data);
    for (const item of generated.relsOf(source)) {
      if (item.type === "chart") {
        const id = `gen${relationIds.size + 1}`;
        relationIds.set(item.id, id);
        const chart = copyChart(generated, item.target, add);
        part.relations.push(relation(id, "chart", chart.name));
      }
    }
  }
  part.bytes = buildSlideXml({
    shapes: slide.shapes,
    backgroundColor: slide.backgroundColor,
    colorMap: colorMapFor(slide.layout),
    frameSource,
    relationIds,
  });
  if (slide.notes) {
    const notes = add("ppt/notesSlides/notesSlide#.xml", {
      contentType: NOTES_TYPE,
      bytes: buildNotesXml(slide.notes),
    });
    notes.relations = [
      relation("rId1", "notesMaster", notesMaster),
      relation("rId2", "slide", part.name),
    ];
    part.relations.push(relation("rId2n", "notesSlide", notes.name));
  }
  return part;
};

/** Fresh document properties: the title, and nothing about who or when. */
const addProperties = (add, title) => {
  const core = add("docProps/core.xml", {
    contentType: "application/vnd.openxmlformats-package.core-properties+xml",
    bytes: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title></cp:coreProperties>`,
  });
  const application = add("docProps/app.xml", {
    contentType:
      "application/vnd.openxmlformats-officedocument.extended-properties+xml",
    bytes: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="${OFFICE}/extended-properties"/>`,
  });
  return [
    {
      id: "rId2",
      fullType:
        "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
      target: core.name,
    },
    relation("rId3", "extended-properties", application.name),
  ];
};

/** Relationships of kept parts, which lead to the parts' new names. */
const retarget = (relations, parts) =>
  relations.map((item) =>
    item.isExternal
      ? item
      : {
          id: item.id,
          type: item.type,
          fullType: item.fullType,
          isExternal: false,
          target: parts.get(item.target).name,
        }
  );

export const assemblePresentation = async (job) => {
  const template = openPresentation(job.template);
  const { pack, document } = template;
  const root = document.documentElement;
  const dropped = childrenOf(root).filter(
    (child) =>
      isNamed(child, ...DROPPED_ELEMENTS) ||
      isNamed(child, "mc:AlternateContent")
  );
  for (const element of dropped) {
    remove(element);
  }
  const { parts: kept, presentation, isPictureLost } = collectParts(template);
  const { add, parts } = createAdder();
  const main = add("ppt/presentation.xml", { contentType: MAIN_TYPE });
  const renamed = new Map(
    Array.from(kept, ([oldName, { pattern, ...entry }]) => [
      oldName,
      add(pattern, entry),
    ])
  );
  for (const part of renamed.values()) {
    part.relations = retarget(part.relations, renamed);
  }
  presentation.document = document;
  presentation.relations = retarget(presentation.relations, renamed);
  const generated = openPackage(job.generated);
  const nextId = createIdMaker(presentation.relations);
  const notesMaster = job.slides.some((slide) => slide.notes)
    ? findNotesMaster({ presentation, generated, add, nextId })
    : undefined;
  const layouts = new Map(
    template.masters
      .flatMap((master) => layoutsOf(pack, master))
      .filter((name) => renamed.has(name))
      .map((name) => [name, renamed.get(name)])
  );
  // A layout is parsed once, however many slides are on it.
  const colorMaps = new Map();
  const colorMapFor = (layout) => {
    if (!colorMaps.has(layout)) {
      colorMaps.set(layout, colorMapOf(pack.get(layout).data));
    }
    return colorMaps.get(layout);
  };
  const context = { generated, add, layouts, colorMapFor, notesMaster };
  const list = toId(document, "sldIdLst", {});
  for (const [index, slide] of job.slides.entries()) {
    const part = addSlide(slide, context);
    const id = nextId("gs");
    presentation.relations.push(relation(id, "slide", part.name));
    list.appendChild(
      toId(document, "sldId", {
        id: String(FIRST_SLIDE_ID + index),
        "r:id": id,
      })
    );
  }
  root.insertBefore(list, findPath(root, "p:sldSz"));
  // Written last, when its relationships are complete.
  const written = writeScrubbed(document, presentation.relations);
  Object.assign(main, {
    bytes: written.bytes,
    relations: written.relations,
  });
  const properties = addProperties(add, job.title);
  const bytes = await writePackage(parts, [
    relation("rId1", "officeDocument", main.name),
    ...properties,
  ]);
  return { bytes, isPictureLost };
};
