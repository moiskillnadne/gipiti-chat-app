// The text of a document is part of the cached prompt prefix, so the worker
// must give exactly what a direct `mammoth` call in the process gave.

import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from "docx";
import mammoth from "mammoth";
import { describe, expect, it, vi } from "vitest";
import { extractDocxText } from "../docx-extract";

vi.mock("server-only", () => ({}));

const MAX_CHARS = 200_000;
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

/** The conversion as it was when it ran in the main process. */
const convertInProcess = async (buffer: Buffer): Promise<string> => {
  const dropImages = mammoth.images.imgElement(() =>
    Promise.resolve({ src: "" })
  );
  const result = await mammoth.convertToHtml(
    { buffer },
    { convertImage: dropImages }
  );
  let html = result.value.replace(/<img[^>]*>/gi, "[изображение]");
  if (html.length > MAX_CHARS) {
    html = `${html.slice(0, MAX_CHARS)}\n\n[документ обрезан: текст слишком длинный]`;
  }
  return html;
};

const image = (): Paragraph =>
  new Paragraph({
    children: [
      new ImageRun({
        type: "png",
        data: PIXEL_PNG,
        transformation: { width: 10, height: 10 },
      }),
    ],
  });

const cell = (text: string): TableCell =>
  new TableCell({ children: [new Paragraph(text)] });

const richDocx = (): Promise<Buffer> =>
  Packer.toBuffer(
    new Document({
      numbering: {
        config: [
          {
            reference: "numbers",
            levels: [
              {
                level: 0,
                format: LevelFormat.DECIMAL,
                text: "%1.",
                alignment: AlignmentType.START,
              },
            ],
          },
        ],
      },
      sections: [
        {
          children: [
            new Paragraph({
              text: "Отчёт за квартал",
              heading: HeadingLevel.HEADING_1,
            }),
            new Paragraph({
              text: "Раздел",
              heading: HeadingLevel.HEADING_2,
            }),
            new Paragraph({ text: "Маркер", bullet: { level: 0 } }),
            new Paragraph({
              text: "Пункт",
              numbering: { reference: "numbers", level: 0 },
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "жирный", bold: true }),
                new TextRun({ text: " и курсив", italics: true }),
                new TextRun(" знаки & < > \" ' 😀"),
              ],
            }),
            new Table({
              rows: [
                new TableRow({ children: [cell("Месяц"), cell("Выручка")] }),
                new TableRow({ children: [cell("Январь"), cell("100")] }),
              ],
            }),
            image(),
            new Paragraph({
              children: [
                new ExternalHyperlink({
                  link: "https://example.com/?a=1&b=2",
                  children: [new TextRun("ссылка")],
                }),
              ],
            }),
          ],
        },
      ],
    })
  );

const longDocx = (): Promise<Buffer> =>
  Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            image(),
            ...Array.from(
              { length: 1500 },
              (_, index) => new Paragraph(`${index} ${"длинный ".repeat(20)}`)
            ),
          ],
        },
      ],
    })
  );

describe("extractDocxText against a direct mammoth call", () => {
  it("gives the same text for headings, lists, a table, styles, an image and a link", async () => {
    // Arrange
    const buffer = await richDocx();
    const expected = await convertInProcess(buffer);

    // Act
    const text = await extractDocxText(buffer);

    // Assert
    expect(text).toBe(expected);
    for (const fragment of ["<h1>", "<ul>", "<ol>", "<table>", "<a href="]) {
      expect(text).toContain(fragment);
    }
    expect(text).toContain("[изображение]");
  });

  it("cuts a long document at the same place", async () => {
    // Arrange
    const buffer = await longDocx();
    const expected = await convertInProcess(buffer);

    // Act
    const text = await extractDocxText(buffer);

    // Assert
    expect(text).toBe(expected);
    expect(text.length).toBeGreaterThan(MAX_CHARS);
  });
});
