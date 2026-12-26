import { describe, expect, it } from "vitest";

import { assertDocxWithinLimits, readPresentationZip } from "../zip-guard.mjs";
import { overlappedZip } from "./overlapped-zip";
import { zipOf } from "./zip-of";

describe("entries that share their data", () => {
  it.each([
    ["a .docx", assertDocxWithinLimits],
    ["a presentation", readPresentationZip],
  ])("refuse %s", (_name, read) => {
    const zip = overlappedZip(20, 10_000);

    expect(() => read(zip)).toThrow("overlapping entries");
  });

  it("are not found in an honest zip", () => {
    const zip = Buffer.from(
      zipOf([
        ["a.xml", "<a/>"],
        ["b.xml", "<b/>"],
      ])
    );

    expect(() => assertDocxWithinLimits(zip)).not.toThrow();
  });
});
