// The text of a presentation, slide by slide, for the model to read.

import { openPresentation } from "./package.mjs";
import {
  attribute,
  childrenOf,
  descendantsOf,
  findPath,
  isNamed,
  JobLimitError,
  parseXml,
} from "./xml.mjs";

const MAX_SLIDES_READ = 300;
/** Numbers, dates and footers repeat on every slide and say nothing. */
const SKIPPED_PLACEHOLDERS = new Set(["sldNum", "dt", "ftr", "hdr", "sldImg"]);
const TITLE_PLACEHOLDERS = new Set(["title", "ctrTitle"]);

const paragraphText = (paragraph) =>
  childrenOf(paragraph, "a:r", "a:br", "a:fld")
    .map((run) =>
      isNamed(run, "a:br") ? " " : (findPath(run, "a:t")?.textContent ?? "")
    )
    .join("")
    .trim();

const linesOf = (textBody) =>
  childrenOf(textBody, "a:p").map(paragraphText).filter(Boolean);

const placeholderType = (shape) => {
  const properties = childrenOf(shape).find((child) =>
    child.localName?.startsWith("nv")
  );
  const placeholder = findPath(properties, "p:nvPr", "p:ph");
  return placeholder ? (attribute(placeholder, "type") ?? "obj") : undefined;
};

const tableLines = (table) =>
  childrenOf(table, "a:tr").map((row) => {
    const cells = childrenOf(row, "a:tc").map((cell) =>
      linesOf(findPath(cell, "a:txBody")).join(" ")
    );
    return `| ${cells.join(" | ")} |`;
  });

const readFrame = (frame, content) => {
  const data = findPath(frame, "a:graphic", "a:graphicData");
  const table = findPath(data, "a:tbl");
  if (table) {
    content.lines.push(...tableLines(table));
  } else if (attribute(data, "uri")?.endsWith("/chart")) {
    content.lines.push("[диаграмма]");
  }
};

/** Shapes of a tree in their order, groups and alternates included. */
const readShapes = (tree, content) => {
  const queue = childrenOf(tree).reverse();
  while (queue.length > 0) {
    const shape = queue.pop();
    if (isNamed(shape, "p:grpSp")) {
      queue.push(...childrenOf(shape).reverse());
    } else if (isNamed(shape, "mc:AlternateContent")) {
      // The first choice only: the alternatives show the same thing.
      queue.push(...childrenOf(childrenOf(shape)[0]).reverse());
    } else if (isNamed(shape, "p:graphicFrame")) {
      readFrame(shape, content);
    } else if (isNamed(shape, "p:pic")) {
      content.lines.push("[изображение]");
    } else if (isNamed(shape, "p:sp")) {
      const type = placeholderType(shape);
      if (SKIPPED_PLACEHOLDERS.has(type)) {
        continue;
      }
      const lines = linesOf(findPath(shape, "p:txBody"));
      if (TITLE_PLACEHOLDERS.has(type)) {
        content.title.push(...lines);
      } else {
        content.lines.push(...lines);
      }
    }
  }
};

const notesOf = (pack, slide) => {
  const notes = pack.related(slide, "notesSlide");
  if (!notes) {
    return [];
  }
  return descendantsOf(parseXml(pack.get(notes).data).documentElement)
    .filter(
      (element) =>
        isNamed(element, "p:sp") && placeholderType(element) === "body"
    )
    .flatMap((shape) => linesOf(findPath(shape, "p:txBody")));
};

const slideText = (pack, slide, number) => {
  const root = parseXml(pack.get(slide).data).documentElement;
  const content = { title: [], lines: [] };
  readShapes(findPath(root, "p:cSld", "p:spTree"), content);
  const notes = notesOf(pack, slide);
  const isHidden = attribute(root, "show") === "0";
  return [
    `Слайд ${number}${isHidden ? " (скрытый)" : ""}`,
    ...(content.title.length > 0
      ? [`Заголовок: ${content.title.join(" ")}`]
      : []),
    ...content.lines,
    ...(notes.length > 0 ? [`Заметки докладчика: ${notes.join("\n")}`] : []),
  ].join("\n");
};

/**
 * Stops reading slides once the text is longer than kept, or once they are
 * together too much to parse: what was read stands.
 */
export const readPresentationText = (bytes, maxChars) => {
  const { pack, slides } = openPresentation(bytes);
  const texts = [];
  let length = 0;
  for (const [index, slide] of slides.slice(0, MAX_SLIDES_READ).entries()) {
    let text;
    try {
      text = slideText(pack, slide, index + 1);
    } catch (error) {
      if (error instanceof JobLimitError) {
        break;
      }
      throw error;
    }
    texts.push(text);
    length += text.length;
    if (length > maxChars) {
      break;
    }
  }
  if (texts.length < slides.length && length <= maxChars) {
    texts.push(
      `[Дальше слайды не прочитаны: всего их ${slides.length}, прочитаны первые ${texts.length}.]`
    );
  }
  return texts.join("\n\n");
};
