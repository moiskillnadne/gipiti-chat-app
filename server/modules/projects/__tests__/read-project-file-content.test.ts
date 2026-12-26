import { beforeEach, describe, expect, it, vi } from "vitest";

import { readProjectFileContent } from "@/server/modules/projects/file-text/read-project-file-content";
import {
  getProjectFileEntries,
  getProjectFileTexts,
  type ProjectFileEntry,
} from "@/server/modules/projects/queries/project-file-texts";

vi.mock("@/server/modules/projects/queries/project-file-texts", () => ({
  getProjectFileEntries: vi.fn(),
  getProjectFileTexts: vi.fn(),
}));

const entry = (
  id: string,
  name: string,
  status: ProjectFileEntry["status"] = "ready"
): ProjectFileEntry => ({
  id,
  name,
  mimeType: "text/plain",
  blobUrl: "https://b.test",
  status,
  charCount: 9000,
  isTruncated: false,
  excerpt: "",
  isDue: false,
  isInProgress: false,
});

const read = (input: { file: string; page?: number; query?: string }) =>
  readProjectFileContent({ projectId: "p1", userId: "u1", ...input });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProjectFileEntries).mockResolvedValue([
    entry("f1", "Опрос.txt"),
    entry("f2", "1"),
    entry("f3", "scan.pdf", "no_text"),
  ]);
  vi.mocked(getProjectFileTexts).mockImplementation(
    async ({ fileIds }) => new Map([[fileIds[0], "х".repeat(9000)]])
  );
});

describe("readProjectFileContent", () => {
  it.each([
    ["опрос.TXT", "Опрос.txt"],
    // A name wins over a number.
    ["1", "1"],
    ["2", "1"],
  ])("finds %j as %s", async (file, fileName) => {
    await expect(read({ file })).resolves.toMatchObject({
      fileName,
      totalPages: 2,
      page: 1,
    });
  });

  it("gives the asked page, and says when there is none", async () => {
    await expect(read({ file: "Опрос.txt", page: 2 })).resolves.toHaveProperty(
      "content.length",
      1000
    );
    await expect(read({ file: "Опрос.txt", page: 3 })).resolves.toHaveProperty(
      "error",
      expect.stringContaining("2 pages")
    );
  });

  it("searches instead when a query is given", async () => {
    await expect(
      read({ file: "Опрос.txt", query: "ххх" })
    ).resolves.toHaveProperty("matches");
  });

  it("names the files when there is no such one", async () => {
    await expect(read({ file: "nope" })).resolves.toHaveProperty(
      "error",
      expect.stringContaining("3. scan.pdf")
    );
  });

  it("reads no text of a file that cannot be read", async () => {
    await expect(read({ file: "scan.pdf" })).resolves.toHaveProperty("error");
    expect(getProjectFileTexts).not.toHaveBeenCalled();
  });
});
