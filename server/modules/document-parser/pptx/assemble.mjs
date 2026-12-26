// New slides on the design of a template. The template's own slides and all
// that only they used are left behind. `job.generated` is our own file, made by
// pptxgenjs: it gives the tables, the charts and a notes master.

import { layoutsOf, openPackage, openPresentation } from "./package.mjs";
import { typeForExtension, writePackage } from "./package-writer.mjs";
import { collectParts, scrubbedBytes } from "./prune.mjs";
import { buildNotesXml, buildSlideXml } from "./slide-parts.mjs";
import {
  childrenOf,
  escapeXml,
  findPath,
  isNamed,
  NS,
  PresentationRefusedError,
  parseXml,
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

const relation = (id, type, target) => ({
  id,
  type,
  fullType: `${OFFICE}/relationships/${type}`,
  isExternal: false,
  target,
});

/** Adds parts under names nothing else has, compared without case. */
const createAdder = (parts) => (pattern, part) => {
  let number = 1;
  let name = pattern.replace("#", number);
  while (parts.has(name.toLowerCase())) {
    number += 1;
    name = pattern.replace("#", number);
  }
  const added = { relations: [], ...part, name };
  parts.set(name.toLowerCase(), added);
  return added;
};

const unusedId = (relations, prefix) => {
  let number = 1;
  while (relations.some(({ id }) => id === `${prefix}${number}`)) {
    number += 1;
  }
  return `${prefix}${number}`;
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

/** Copies a chart with its workbook, or gives the notes master of our file. */
const copyPart = (generated, source, add, pattern) =>
  add(pattern, {
    contentType: generated.contentTypeOf(source),
    bytes: generated.get(source).data,
  });

const copyChart = (generated, source, add) => {
  const chart = copyPart(generated, source, add, "ppt/charts/chart#.xml");
  chart.relations = generated
    .relsOf(source)
    .filter((item) => item.type === "package" && generated.get(item.target))
    .map((item) => {
      const workbook = add("ppt/embeddings/Microsoft_Excel_Worksheet#.xlsx", {
        contentType: typeForExtension("xlsx"),
        bytes: generated.get(item.target).data,
      });
      return { ...item, target: workbook.name };
    });
  return chart;
};

/** Our own notes master with its theme, for a template that has none. */
const addOwnNotesMaster = ({ presentation, generated, add }) => {
  const source = "ppt/notesMasters/notesMaster1.xml";
  if (!generated.get(source)) {
    throw new PresentationRefusedError("no notes master");
  }
  const master = copyPart(
    generated,
    source,
    add,
    "ppt/notesMasters/notesMaster#.xml"
  );
  const themeSource = generated.related(source, "theme");
  if (themeSource) {
    const theme = copyPart(generated, themeSource, add, "ppt/theme/theme#.xml");
    master.relations = [relation("rId1", "theme", theme.name)];
  }
  const id = unusedId(presentation.relations, "gn");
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

const addSlide = (slide, { pack, generated, add, layouts, notesMaster }) => {
  if (!layouts.has(slide.layout)) {
    throw new PresentationRefusedError("unknown layout");
  }
  const part = add("ppt/slides/slide#.xml", { contentType: SLIDE_TYPE });
  part.relations = [relation("rId1", "slideLayout", slide.layout)];
  for (const image of slide.images) {
    const media = add(`ppt/media/image#.${image.extension}`, {
      contentType: typeForExtension(image.extension),
      bytes: image.data,
    });
    part.relations.push(relation(image.id, "image", media.name));
  }
  const relationIds = new Map();
  let frameSource;
  if (slide.frameSlide) {
    const source = `ppt/slides/slide${slide.frameSlide}.xml`;
    frameSource = parseXml(generated.get(source).data);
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
    layoutBytes: pack.get(slide.layout).data,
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
const addProperties = (parts, title) => {
  const add = createAdder(parts);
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
  const parts = collectParts(template);
  const main = parts.get(template.part.toLowerCase());
  main.contentType = MAIN_TYPE;
  const presentation = { document, relations: main.relations };
  const generated = openPackage(job.generated);
  const add = createAdder(parts);
  const notesMaster = job.slides.some((slide) => slide.notes)
    ? findNotesMaster({ presentation, generated, add })
    : undefined;
  const layouts = new Set(
    template.masters.flatMap((master) => layoutsOf(pack, master))
  );
  const context = { pack, generated, add, layouts, notesMaster };
  const list = toId(document, "sldIdLst", {});
  for (const [index, slide] of job.slides.entries()) {
    const part = addSlide(slide, context);
    const id = unusedId(presentation.relations, "gs");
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
  main.relations = presentation.relations;
  main.bytes = scrubbedBytes(document, main.relations);
  return await writePackage(parts, [
    relation("rId1", "officeDocument", main.name),
    ...addProperties(parts, job.title),
  ]);
};
