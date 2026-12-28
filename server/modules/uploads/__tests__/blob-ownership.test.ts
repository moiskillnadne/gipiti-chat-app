import { describe, expect, it } from "vitest";

import {
  decideBlobOwnership,
  listDeletionTargets,
} from "@/server/modules/uploads/blob-ownership";

const HOST = "store1.public.blob.vercel-storage.com";
const url = (pathname: string): string => `https://${HOST}/${pathname}`;

const decide = (
  pathname: string,
  extra: { isProjectFile?: boolean; documentUserIds?: string[] } = {}
) =>
  decideBlobOwnership({
    url: url(pathname),
    userId: "me",
    storeHost: HOST,
    isProjectFile: false,
    documentUserIds: [],
    ...extra,
  });

describe("decideBlobOwnership", () => {
  it.each([
    ["my upload", "u/me/up/a.png", "proven"],
    ["my normalised copy", "u/me/up/normalized/a.txt", "proven"],
    ["another user's upload", "u/you/up/a.png", "foreign"],
    ["a path that only starts like mine", "u/me/a.png", "foreign"],
    ["an old upload nobody is recorded for", "a-Ab3.png", "unproven"],
  ])("judges %s", (_case, pathname, expected) => {
    expect(decide(pathname)).toBe(expected);
  });

  it("proves a generated file by my Document row", () => {
    expect(decide("generated-1.png", { documentUserIds: ["me"] })).toBe(
      "proven"
    );
  });

  it("refuses a generated file another user has a Document row for", () => {
    expect(decide("generated-1.png", { documentUserIds: ["you"] })).toBe(
      "foreign"
    );
  });

  it("proves a file read from my project", () => {
    expect(decide("projects/p/1-a.pdf", { isProjectFile: true })).toBe(
      "proven"
    );
  });

  it("refuses a file outside our store", () => {
    const ownership = decideBlobOwnership({
      url: "https://other.public.blob.vercel-storage.com/a.png",
      userId: "me",
      storeHost: HOST,
      isProjectFile: true,
      documentUserIds: [],
    });

    expect(ownership).toBe("foreign");
  });
});

describe("listDeletionTargets", () => {
  it.each(["u/me/up/a.txt", "u/me/up/normalized/a.txt"])(
    "takes the original and the normalised copy for %s",
    (pathname) => {
      expect(listDeletionTargets(url(pathname))).toEqual([
        url("u/me/up/a.txt"),
        url("u/me/up/normalized/a.txt"),
      ]);
    }
  );

  it("takes only the file itself otherwise", () => {
    expect(listDeletionTargets(url("generated-1.png"))).toEqual([
      url("generated-1.png"),
    ]);
  });
});
