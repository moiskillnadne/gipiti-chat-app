// biome-ignore-all lint/performance/useTopLevelRegex: patterns read best beside the assertion
/** Hostile templates, through the real worker. */

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/document-images", () => ({
  loadDocumentImages: vi.fn(() => Promise.resolve(new Map())),
}));

import { createTemplatePptx } from "@/lib/ai/pptx/create-template-pptx";
import type { Deck } from "@/lib/ai/pptx/deck-schema";
import {
  changeFile,
  editEntry,
  findIntegrityProblems,
  readEntries,
  readTemplate,
} from "@/server/modules/document-parser/__tests__/pptx-files";

const RELS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MASTER = "ppt/slideMasters/slideMaster1.xml";
const MASTER_RELS = "ppt/slideMasters/_rels/slideMaster1.xml.rels";
const THEME = "ppt/theme/theme1.xml";
const BEACON = "http://127.0.0.1:8099/beacon.png";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const DECK: Deck = {
  title: "T",
  slides: [
    { layout: "title", title: "Hi", subtitle: "s" },
    { layout: "bullets", title: "List", bullets: ["a"], notes: "note" },
  ],
};

type Change = Parameters<typeof changeFile>[1];

const base = () => readTemplate("corporate-4x3.pptx");

const relation = (
  id: string,
  type: string,
  target: string,
  isExternal = false
): string =>
  `<Relationship Id="${id}" Type="${RELS}/${type}" Target="${target}"${isExternal ? ' TargetMode="External"' : ""}/>`;

const addRelations =
  (xml: string): Change =>
  (zip) =>
    editEntry(zip, MASTER_RELS, (text) =>
      text.replace("</Relationships>", `${xml}</Relationships>`)
    );

const addShapes =
  (xml: string): Change =>
  (zip) =>
    editEntry(zip, MASTER, (text) =>
      text.replace("</p:spTree>", `${xml}</p:spTree>`)
    );

const addType =
  (extension: string, type: string): Change =>
  (zip) =>
    editEntry(zip, "[Content_Types].xml", (text) =>
      text.replace(
        "</Types>",
        `<Default Extension="${extension}" ContentType="${type}"/></Types>`
      )
    );

const change = (...changes: Change[]): Promise<Buffer> =>
  changeFile(base(), async (zip) => {
    for (const step of changes) {
      await step(zip);
    }
  });

const build = async (template: Uint8Array) => {
  const { buffer } = await createTemplatePptx(DECK, { template });
  const entries = await readEntries(buffer);
  const all = [...entries.values()].join("\n");
  const relations = [...entries]
    .filter(([name]) => name.endsWith(".rels"))
    .map(([, text]) => text)
    .join("");
  return { buffer, entries, all, relations };
};

const refused = async (
  template: Uint8Array,
  reason = "PresentationRefusedError"
): Promise<void> => {
  // biome-ignore lint/suspicious/noMisplacedAssertion: called from tests only
  await expect(createTemplatePptx(DECK, { template })).rejects.toMatchObject({
    reason,
  });
};

const picture = (attributes: string, id = 900): string =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="x"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip ${attributes}/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>`;

describe("parts of a hostile template", { timeout: 30_000 }, () => {
  it.each([
    ["a relationships file", "_rels/slideMaster1.xml.rels"],
    ["the content types", "/[Content_Types].xml"],
    ["the package relationships", "/_rels/.rels"],
    ["the document properties", "/docProps/core.xml"],
    ["another kind of part", "../theme/theme1.xml"],
  ])("does not take %s for a picture", async (_name, target) => {
    const template = await change(
      addRelations(
        relation("rId900", "image", BEACON, true) +
          relation("rId901", "image", target)
      ),
      addShapes(picture('r:embed="rId901"'))
    );

    const { buffer, relations, all } = await build(template);

    expect(relations).not.toContain("127.0.0.1");
    expect(all).not.toContain('r:embed="rId901"');
    expect(await findIntegrityProblems(buffer)).toEqual([]);
  });

  it("gives every kept part a name of ours", async () => {
    const template = await change(
      (zip) => {
        zip.file("ppt/slideMasters/..\\..\\Startup\\evil.png", PNG);
      },
      addRelations(relation("rId900", "image", "..\\..\\Startup\\evil.png")),
      addShapes(picture('r:embed="rId900"'))
    );

    const { entries, relations } = await build(template);

    expect([...entries.keys()].join()).not.toContain("evil");
    expect(relations).not.toContain("evil");
  });

  it("takes a picture only when its bytes are one", async () => {
    const template = await change(
      (zip) => {
        zip.file("ppt/media/payload.png", "MZ not a picture");
      },
      addRelations(relation("rId900", "image", "../media/payload.png")),
      addShapes(picture('r:embed="rId900"'))
    );

    const { all } = await build(template);

    expect(all).not.toContain("MZ not a picture");
  });

  it("writes a theme anew, however its namespace is spelled", async () => {
    const template = await change(
      (zip) => {
        zip.file(
          "ppt/theme/_rels/theme1.xml.rels",
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relation("rId1", "image", BEACON, true)}</Relationships>`
        );
      },
      (zip) =>
        editEntry(zip, THEME, (text) =>
          text.replace(
            "</a:bgFillStyleLst>",
            '<a:blipFill xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relation&#115;hips"><a:blip r:link="rId1"/><a:stretch/></a:blipFill></a:bgFillStyleLst>'
          )
        )
    );

    const { all, buffer } = await build(template);

    expect(all).not.toContain("127.0.0.1");
    expect(all).not.toContain('r:link="rId1"');
    expect(await findIntegrityProblems(buffer)).toEqual([]);
  });

  it("refuses the strict namespaces", async () => {
    const template = await change(
      addShapes(
        '<p:sp xmlns:q="http://purl.oclc.org/ooxml/officeDocument/relationships" q:link="rId900"/>'
      )
    );

    await refused(template);
  });

  it("lets an outside address stand on a link only", async () => {
    const ole =
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="901" name="ole"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="u"><p:oleObj r:id="rId900"><p:link/></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>';
    const template = await change(
      addRelations(relation("rId900", "hyperlink", BEACON, true)),
      addShapes(
        picture('r:link="rId900"') +
          picture('r:embed="rId900"', 902) +
          ole +
          '<p:sp><p:nvSpPr><p:cNvPr id="903" name="l"><a:hlinkClick r:id="rId900"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp>'
      )
    );

    const { all } = await build(template);

    expect(all).not.toContain("r:link=");
    expect(all).not.toContain('r:embed="rId900"');
    expect(all).not.toContain("oleObj");
    expect(all).toContain('<a:hlinkClick r:id="rId900"/>');
  });

  it("keeps no action but a jump between slides", async () => {
    const link = (action: string, id: number): string =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="a"><a:hlinkClick r:id="" action="${action}"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp>`;
    const actions = [
      " ppaction://program",
      "&#x9;ppaction://macro?name=x",
      "ppaction://hlinkfile",
      "ppaction://hlinkpres?slideindex=1",
      "ppaction:program",
      "ppaction://customshow?id=0",
      "ppaction://hlinkshowjump?jump=nextslide",
    ];
    const template = await change(
      addShapes(actions.map((action, at) => link(action, 910 + at)).join(""))
    );

    const { all } = await build(template);

    expect(all.match(/action="[^"]*"/g)).toEqual([
      'action="ppaction://hlinkshowjump?jump=nextslide"',
    ]);
  });

  it("leaves a picture nothing shows", async () => {
    const template = await change(
      (zip) => {
        zip.file(
          "ppt/media/old.png",
          Buffer.concat([PNG, Buffer.from("SECRET")])
        );
      },
      addRelations(relation("rId900", "image", "../media/old.png"))
    );

    const { all } = await build(template);

    expect(all).not.toContain("SECRET");
  });

  it("drops an SVG and keeps the PNG it stands for", async () => {
    const svg =
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd"><svg xmlns="http://www.w3.org/2000/svg"><image href="http://127.0.0.1:8099/svg.png"/></svg>';
    const template = await change(
      (zip) => {
        zip.file("ppt/media/logo.svg", svg);
        zip.file("ppt/media/logo.png", PNG);
      },
      addType("svg", "image/svg+xml"),
      addRelations(
        relation("rId900", "image", "../media/logo.png") +
          relation("rId901", "image", "../media/logo.svg")
      ),
      addShapes(
        '<p:pic><p:nvPicPr><p:cNvPr id="920" name="svg"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId900"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId901"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>'
      )
    );

    const { all, buffer } = await build(template);

    expect(all).toContain('r:embed="rId900"');
    expect(all).not.toContain("svg.png");
    expect(all).not.toContain("svgBlip");
    expect(await findIntegrityProblems(buffer)).toEqual([]);
  });
});

/** Deeper than the XML parser can take in reasonable time. */
const nested = (count: number): string => {
  const open = Array.from(
    { length: count },
    (_, index) => `<g xmlns:a${index}="u">`
  ).join("");
  return `${open}${"</g>".repeat(count)}`;
};

describe("a template built to take too long", { timeout: 30_000 }, () => {
  const layout = "ppt/slideLayouts/slideLayout2.xml";

  it.each([
    ["nested elements that each declare a prefix", nested(60_000)],
    ["very deep nesting", `${"<g>".repeat(100_000)}${"</g>".repeat(100_000)}`],
    [
      "one element with a great many attributes",
      `<g ${Array.from({ length: 100_000 }, (_, i) => `b${i}="1"`).join(" ")}/>`,
    ],
    ["a great many elements", "<a:p/>".repeat(500_000)],
    ["mismatched tags", "<a:x></a:y>".repeat(1000)],
  ])("refuses %s at once", async (_name, xml) => {
    const template = await changeFile(base(), (zip) =>
      editEntry(zip, layout, (text) =>
        text.replace("</p:spTree>", `${xml}</p:spTree>`)
      )
    );
    const started = Date.now();

    await refused(template);

    expect(Date.now() - started).toBeLessThan(2000);
  });

  it.each([
    ["UTF-7", Buffer.from('<?xml version="1.0" encoding="UTF-7"?><a/>')],
    [
      "UTF-16 without a mark",
      Buffer.from('<?xml version="1.0"?><!DOCTYPE a><a/>', "utf16le"),
    ],
  ])("refuses XML in %s", async (_name, bytes) => {
    const template = await change((zip) => {
      zip.file("ppt/tableStyles.xml", bytes);
    });

    await refused(template);
  });

  it("refuses more pictures than a design has", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(26 * 1024 * 1024)]);
    const template = await change(
      (zip) => {
        zip.file("ppt/media/big.png", big);
      },
      addRelations(relation("rId900", "image", "../media/big.png")),
      addShapes(picture('r:embed="rId900"'))
    );

    await refused(template, "TemplateTooLargeError");
  });
});

describe("numbers and words of a hostile template", { timeout: 30_000 }, () => {
  it.each(["1e300", "Infinity", "914400000000", "1"])(
    "refuses a slide %s wide",
    async (width) => {
      const template = await changeFile(base(), (zip) =>
        editEntry(zip, "ppt/presentation.xml", (text) =>
          text.replace(/(<p:sldSz[^>]*cx=")[^"]*/, `$1${width}`)
        )
      );

      await refused(template);
    }
  );

  it.each(["__proto__", "constructor", "toString"])(
    "reads a colour named %s as none",
    async (name) => {
      const template = await changeFile(base(), (zip) =>
        editEntry(zip, MASTER, (text) =>
          text
            .replace(/bg1="[^"]*"/, `bg1="${name}"`)
            .replace(/tx1="[^"]*"/, `tx1="${name}"`)
        )
      );

      const { buffer } = await build(template);

      expect(await findIntegrityProblems(buffer)).toEqual([]);
    }
  );

  it("writes no impossible number for absurd placeholders", async () => {
    const template = await changeFile(base(), async (zip) => {
      for (const name of Object.keys(zip.files)) {
        if (/slide(Master|Layout)s\/[^/]*\.xml$/.test(name)) {
          await editEntry(zip, name, (text) =>
            text
              .replace(
                /<a:ext cx="[^"]*" cy="[^"]*"/g,
                '<a:ext cx="1e300" cy="1"'
              )
              .replace(/ sz="\d+"/g, ' sz="Infinity"')
          );
        }
      }
    });

    const { entries } = await build(template);
    const slides = [...entries]
      .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .map(([, text]) => text)
      .join("");

    expect(slides).not.toMatch(/(x|y|cx|cy|sz)="[^"]*(NaN|Infinity|e\+)/);
  });
});
