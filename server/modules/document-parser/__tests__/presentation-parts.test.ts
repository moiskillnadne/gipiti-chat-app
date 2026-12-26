/** Single steps of the presentation worker, without the worker. */

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { writePackage } from "../pptx/package-writer.mjs";
import { placeholdersOf } from "../pptx/placeholders.mjs";
import { parseOwnXml } from "../pptx/xml.mjs";

describe("writePackage", { timeout: 30_000 }, () => {
  it("refuses a file over 30 MB", async () => {
    const part = {
      name: "ppt/media/image1.png",
      contentType: "image/png",
      bytes: randomBytes(31 * 1024 * 1024),
      relations: [],
    };

    const outcome = await writePackage([part], []).then(
      () => "written",
      (error: Error) => error.name
    );

    expect(outcome).toBe("OutputTooLargeError");
  });
});

describe("placeholdersOf", () => {
  it("returns no number outside its bounds", () => {
    const xml = `<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="-5"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="1e300" y="0"/><a:ext cx="Infinity" cy="100"/></a:xfrm></p:spPr><p:txBody><a:bodyPr lIns="-1" tIns="1e20"><a:normAutofit fontScale="5"/></a:bodyPr><a:lstStyle><a:lvl1pPr marL="NaN"><a:lnSpc><a:spcPct val="1e12"/></a:lnSpc><a:defRPr sz="Infinity"/></a:lvl1pPr></a:lstStyle></p:txBody></p:sp></p:spTree></p:cSld></p:sldLayout>`;

    const [placeholder] = placeholdersOf(
      parseOwnXml(Buffer.from(xml)).documentElement
    );

    expect(placeholder).toMatchObject({ idx: null, rect: undefined });
    expect(placeholder.level).toEqual({});
    expect(placeholder.body).toEqual({});
  });
});
