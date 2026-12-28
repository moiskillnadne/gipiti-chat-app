import { describe, expect, it } from "vitest";

import { readDiagramSize } from "@/components/elements/diagram-frames";

const frameSource = (html: string): string =>
  `data:text/html;charset=UTF-8;base64,${Buffer.from(html).toString("base64")}`;

const svgSource = (attributes: string, content = ""): string =>
  frameSource(
    `<body style="margin:0"><svg ${attributes}>${content}</svg></body>`
  );

describe("readDiagramSize", () => {
  it("should read the view box and the width limit", () => {
    const source = svgSource(
      'id="m" width="100%" style="max-width: 657.5px;" viewBox="-50 -10 657.5 355"',
      "<text>Пользователь</text>"
    );

    expect(readDiagramSize(source)).toEqual({
      width: 657.5,
      height: 355,
      maxWidth: 657.5,
    });
  });

  it("should take the view box width where no limit is given", () => {
    expect(readDiagramSize(svgSource('viewBox="0 0 300 900"'))).toEqual({
      width: 300,
      height: 900,
      maxWidth: 300,
    });
  });

  it("should read only the start of a long diagram", () => {
    const source = svgSource('viewBox="0 0 10 20"', "<g>ё</g>".repeat(20_000));

    expect(readDiagramSize(source)?.height).toBe(20);
  });

  it.each([
    ["another address", "https://example.com/a.svg"],
    ["bytes that are not base64", "data:text/html;base64,%%%%"],
    ["no SVG", frameSource("<body>text</body>")],
    ["no view box", svgSource('width="100%"')],
    ["a size that is not a number", svgSource('viewBox="0 0 NaN 10"')],
    ["a size with an exponent", svgSource('viewBox="0 0 1e9 10"')],
    ["an empty size", svgSource('viewBox="0 0 0 0"')],
    [
      "a view box of an inner element only",
      svgSource('width="1"', '<marker viewBox="0 0 10 10"></marker>'),
    ],
  ])("should give nothing for %s", (_name, source) => {
    expect(readDiagramSize(source)).toBeNull();
  });
});
