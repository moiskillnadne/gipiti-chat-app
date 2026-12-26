// The kinds of parts a template may bring. A part is taken over one of these
// relationships only, when its content type and its bytes fit it, and gets a
// name of ours: nothing of a template's own names goes into the new file.

const OFFICE =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const MS = "http://schemas.microsoft.com/office";
const TYPES = "application/vnd.openxmlformats-officedocument";

const startsWith = (bytes, signature, at = 0) =>
  signature.every((byte, index) => bytes[at + index] === byte);

const text = (value) => [...Buffer.from(value, "latin1")];

/**
 * Extension and first bytes by content type. A picture is what its first bytes
 * say, whatever it is named or declared as.
 */
const IMAGES = {
  "image/png": ["png", (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47])],
  "image/jpeg": ["jpeg", (b) => startsWith(b, [0xff, 0xd8, 0xff])],
  "image/gif": ["gif", (b) => startsWith(b, text("GIF8"))],
  "image/bmp": ["bmp", (b) => startsWith(b, text("BM"))],
  "image/tiff": [
    "tiff",
    (b) => startsWith(b, [0x49, 0x49, 0x2a]) || startsWith(b, [0x4d, 0x4d, 0]),
  ],
  "image/x-emf": [
    "emf",
    (b) => startsWith(b, [1, 0, 0, 0]) && startsWith(b, text(" EMF"), 40),
  ],
  "image/x-wmf": [
    "wmf",
    (b) =>
      startsWith(b, [0xd7, 0xcd, 0xc6, 0x9a]) ||
      startsWith(b, [1, 0, 9, 0]) ||
      startsWith(b, [2, 0, 9, 0]),
  ],
};

const anyBytes = () => true;

const MEDIA = {
  "audio/mpeg": ["mp3", anyBytes],
  "audio/mp4": ["m4a", anyBytes],
  "audio/wav": ["wav", anyBytes],
  "audio/x-wav": ["wav", anyBytes],
  "video/mp4": ["mp4", anyBytes],
  "video/quicktime": ["mov", anyBytes],
  "video/x-m4v": ["m4v", anyBytes],
};

const FONTS = {
  "application/x-fontdata": ["fntdata", anyBytes],
  [`${TYPES}.obfuscatedFont`]: ["odttf", anyBytes],
};

const xml = (pattern, contentType) => ({ pattern, contentType, isXml: true });
const binary = (pattern, types) => ({ pattern, types, isXml: false });
const picture = (pattern) => ({ pattern, isPicture: true, isXml: false });

/** By relationship type, as written in full. */
export const KINDS = new Map(
  Object.entries({
    [`${OFFICE}slideMaster`]: xml(
      "ppt/slideMasters/slideMaster#.xml",
      `${TYPES}.presentationml.slideMaster+xml`
    ),
    [`${OFFICE}slideLayout`]: xml(
      "ppt/slideLayouts/slideLayout#.xml",
      `${TYPES}.presentationml.slideLayout+xml`
    ),
    [`${OFFICE}notesMaster`]: xml(
      "ppt/notesMasters/notesMaster#.xml",
      `${TYPES}.presentationml.notesMaster+xml`
    ),
    [`${OFFICE}theme`]: xml("ppt/theme/theme#.xml", `${TYPES}.theme+xml`),
    [`${OFFICE}themeOverride`]: xml(
      "ppt/theme/themeOverride#.xml",
      `${TYPES}.themeOverride+xml`
    ),
    [`${OFFICE}tableStyles`]: xml(
      "ppt/tableStyles#.xml",
      `${TYPES}.presentationml.tableStyles+xml`
    ),
    [`${OFFICE}chart`]: xml(
      "ppt/charts/chart#.xml",
      `${TYPES}.drawingml.chart+xml`
    ),
    [`${MS}/2011/relationships/chartStyle`]: xml(
      "ppt/charts/style#.xml",
      "application/vnd.ms-office.chartstyle+xml"
    ),
    [`${MS}/2011/relationships/chartColorStyle`]: xml(
      "ppt/charts/colors#.xml",
      "application/vnd.ms-office.chartcolorstyle+xml"
    ),
    [`${OFFICE}chartUserShapes`]: xml(
      "ppt/drawings/drawing#.xml",
      `${TYPES}.drawingml.chartshapes+xml`
    ),
    [`${OFFICE}diagramData`]: xml(
      "ppt/diagrams/data#.xml",
      `${TYPES}.drawingml.diagramData+xml`
    ),
    [`${OFFICE}diagramLayout`]: xml(
      "ppt/diagrams/layout#.xml",
      `${TYPES}.drawingml.diagramLayout+xml`
    ),
    [`${OFFICE}diagramQuickStyle`]: xml(
      "ppt/diagrams/quickStyle#.xml",
      `${TYPES}.drawingml.diagramStyle+xml`
    ),
    [`${OFFICE}diagramColors`]: xml(
      "ppt/diagrams/colors#.xml",
      `${TYPES}.drawingml.diagramColors+xml`
    ),
    [`${MS}/2007/relationships/diagramDrawing`]: xml(
      "ppt/diagrams/drawing#.xml",
      "application/vnd.ms-office.drawingml.diagramDrawing+xml"
    ),
    [`${OFFICE}image`]: picture("ppt/media/image#"),
    [`${MS}/2007/relationships/hdphoto`]: binary("ppt/media/hdphoto#", {
      "image/vnd.ms-photo": ["wdp", anyBytes],
    }),
    [`${MS}/2007/relationships/media`]: binary("ppt/media/media#", MEDIA),
    [`${OFFICE}video`]: binary("ppt/media/media#", MEDIA),
    [`${OFFICE}audio`]: binary("ppt/media/media#", MEDIA),
    [`${OFFICE}font`]: binary("ppt/fonts/font#", FONTS),
  })
);

export const HYPERLINK = `${OFFICE}hyperlink`;

/** Kept only while the XML still refers to them. */
export const REFERENCED_ONLY = new Set([
  HYPERLINK,
  `${OFFICE}image`,
  `${OFFICE}chart`,
  `${OFFICE}video`,
  `${OFFICE}audio`,
  `${MS}/2007/relationships/media`,
  `${MS}/2007/relationships/hdphoto`,
]);

/** Of the presentation itself. Its old slides are not among them. */
export const PRESENTATION_KINDS = new Set(
  ["slideMaster", "notesMaster", "theme", "tableStyles", "font"].map(
    (type) => `${OFFICE}${type}`
  )
);

/** Names that are never taken as a part, whatever claims to point at them. */
const RESERVED_NAME =
  /(^|\/)_rels\/|\.rels$|^\[content_types\]\.xml$|^docprops\//i;
const XML_NAME = /\.xml$/i;
/**
 * The name pattern and content type the target of a relationship goes into the
 * new file with, or undefined when it may not go there.
 */
export const fitPart = (kind, { name, contentType, data }) => {
  if (RESERVED_NAME.test(name)) {
    return;
  }
  if (kind.isXml) {
    return contentType === kind.contentType
      ? { pattern: kind.pattern, contentType }
      : undefined;
  }
  if (XML_NAME.test(name)) {
    return;
  }
  const types = kind.isPicture ? IMAGES : kind.types;
  const type = kind.isPicture
    ? Object.keys(types).find((known) => types[known][1](data))
    : contentType;
  const fitting = Object.hasOwn(types, type ?? "") ? types[type] : undefined;
  if (!fitting?.[1](data)) {
    return;
  }
  return { pattern: `${kind.pattern}.${fitting[0]}`, contentType: type };
};
