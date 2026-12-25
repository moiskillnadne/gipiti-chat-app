import { describe, expect, it } from "vitest";
import type { ProjectFileDto } from "@/client/shared/api/types";
import {
  getCapacityPercent,
  getFileTextState,
  getProjectFileKind,
  hasProcessingFile,
  PROCESSING_WINDOW_MS,
  PROJECT_TEXT_CAPACITY_CHARS,
} from "@/components/projects/home/model/file-text";
import messages from "@/messages/ru.json" with { type: "json" };
import { MAX_PROJECT_TEXT_CHARS } from "@/server/modules/projects/file-text/file-text-limits";

const CREATED_AT = "2026-12-01T00:00:00.000Z";
const CREATED = Date.parse(CREATED_AT);

const buildFile = (overrides: Partial<ProjectFileDto>): ProjectFileDto => ({
  id: "file",
  name: "a.pdf",
  sizeBytes: 10,
  mediaType: "application/pdf",
  url: "https://example.com/a.pdf",
  createdAt: CREATED_AT,
  textStatus: "pending",
  charCount: 0,
  ...overrides,
});

describe("file text state", () => {
  it.each(["ready", "no_text", "unsupported", "failed"] as const)(
    "keeps the settled status %s, which has a text",
    (textStatus) => {
      expect(getFileTextState(buildFile({ textStatus }), CREATED)).toBe(
        textStatus
      );
      expect(messages.projects.home.fileStatus[textStatus]).toBeTruthy();
    }
  );

  it("reads a fresh pending file as being processed", () => {
    expect(getFileTextState(buildFile({}), CREATED + 1000)).toBe("processing");
  });

  it("reads an old pending file as not read yet", () => {
    const state = getFileTextState(
      buildFile({}),
      CREATED + PROCESSING_WINDOW_MS
    );

    expect(state).toBe("unread");
  });

  it("counts from the upload of this browser, whatever the server clock", () => {
    const now = CREATED + 10 * PROCESSING_WINDOW_MS;

    expect(getFileTextState(buildFile({}), now, now - 1000)).toBe("processing");
  });

  it("stops asking by itself", () => {
    const files = [buildFile({})];

    expect(hasProcessingFile(files, CREATED, new Map())).toBe(true);
    expect(
      hasProcessingFile(files, CREATED + PROCESSING_WINDOW_MS, new Map())
    ).toBe(false);
  });
});

describe("capacity", () => {
  it("uses the server's limit", () => {
    expect(PROJECT_TEXT_CAPACITY_CHARS).toBe(MAX_PROJECT_TEXT_CHARS);
  });

  it.each([
    [[0], 0],
    [[10], 1],
    [[140_000, 3000], 14],
    [[900_000, 900_000], 100],
  ])("shows %j characters as %i percent", (counts, percent) => {
    const files = counts.map((charCount) => buildFile({ charCount }));

    expect(getCapacityPercent(files)).toBe(percent);
  });
});

describe("file kind for analytics", () => {
  it.each([
    ["a.PDF", "", "pdf"],
    ["a.docx", "", "docx"],
    ["a.csv", "application/vnd.ms-excel", "text"],
    ["a", "text/plain", "text"],
    ["a.doc", "application/msword", "other"],
  ])("reads %s as %s", (name, mediaType, kind) => {
    expect(getProjectFileKind(name, mediaType)).toBe(kind);
  });
});
