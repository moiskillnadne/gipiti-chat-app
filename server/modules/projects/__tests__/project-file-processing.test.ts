import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadProjectFilesContext } from "@/server/modules/projects/file-text/load-project-files-context";
import { extractProjectFileText } from "@/server/modules/projects/file-text/process-project-file";
import {
  claimFileExtraction,
  getProjectFileEntries,
  getProjectFileTexts,
  type ProjectFileEntry,
  saveFileText,
} from "@/server/modules/projects/queries/project-file-texts";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/projects/queries/project-file-texts", () => ({
  claimFileExtraction: vi.fn(),
  getProjectFileEntries: vi.fn(),
  getProjectFileTexts: vi.fn(),
  saveFileText: vi.fn(),
}));
vi.mock("@/server/modules/uploads/attachment-fetch-policy", () => ({
  fetchAttachmentBytes: vi.fn(),
}));

const SECRET_TEXT = "secret words of the file";
const file = { id: "f1", mimeType: "text/plain", blobUrl: "https://b.test/f1" };

const entry = (overrides: Partial<ProjectFileEntry>): ProjectFileEntry => ({
  ...file,
  name: "a.txt",
  status: null,
  charCount: 0,
  isTruncated: false,
  excerpt: "",
  isDue: true,
  isInProgress: false,
  ...overrides,
});

const ready = entry({ status: "ready", charCount: 2, isDue: false });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.mocked(claimFileExtraction).mockResolvedValue(true);
  vi.mocked(fetchAttachmentBytes).mockResolvedValue(
    new TextEncoder().encode("ok")
  );
  vi.mocked(getProjectFileTexts).mockResolvedValue(new Map([["f1", "ok"]]));
});

describe("extractProjectFileText", () => {
  it("does nothing for a file another call has taken", async () => {
    vi.mocked(claimFileExtraction).mockResolvedValue(false);

    await extractProjectFileText(file);

    expect(fetchAttachmentBytes).not.toHaveBeenCalled();
    expect(saveFileText).not.toHaveBeenCalled();
  });

  it("stores what it read", async () => {
    await extractProjectFileText(file);

    expect(saveFileText).toHaveBeenCalledExactlyOnceWith({
      fileId: "f1",
      status: "ready",
      text: "ok",
      isTruncated: false,
    });
  });

  it("marks a file that cannot be read as failed", async () => {
    vi.mocked(fetchAttachmentBytes).mockRejectedValue(new Error("gone"));

    await expect(extractProjectFileText(file)).resolves.toBeUndefined();

    expect(saveFileText).toHaveBeenCalledExactlyOnceWith({
      fileId: "f1",
      status: "failed",
    });
  });

  it("never rejects and never logs the text", async () => {
    // A database error carries the query's values in its message.
    vi.mocked(saveFileText).mockRejectedValue(new Error(SECRET_TEXT));

    await expect(extractProjectFileText(file)).resolves.toBeUndefined();

    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      SECRET_TEXT
    );
  });
});

describe("loadProjectFilesContext", () => {
  const load = (runAfterResponse = vi.fn()) =>
    loadProjectFilesContext({
      projectId: "p1",
      userId: "u1",
      hasTools: true,
      runAfterResponse,
    });

  it("reads a file nobody has read, then shows it", async () => {
    vi.mocked(getProjectFileEntries)
      .mockResolvedValueOnce([entry({})])
      .mockResolvedValue([ready]);
    const runAfterResponse = vi.fn();

    const block = await load(runAfterResponse);

    expect(saveFileText).toHaveBeenCalledOnce();
    expect(runAfterResponse).toHaveBeenCalledOnce();
    expect(block).toContain("\nok\n");
  });

  it("starts no work for files that are read", async () => {
    vi.mocked(getProjectFileEntries).mockResolvedValue([ready]);
    const runAfterResponse = vi.fn();

    await load(runAfterResponse);

    expect(claimFileExtraction).not.toHaveBeenCalled();
    expect(runAfterResponse).not.toHaveBeenCalled();
  });

  it("waits five seconds at most, and lets the work go on", async () => {
    vi.useFakeTimers();
    vi.mocked(getProjectFileEntries)
      .mockResolvedValueOnce([entry({})])
      .mockResolvedValue([
        entry({ status: "pending", isDue: false, isInProgress: true }),
      ]);
    vi.mocked(fetchAttachmentBytes).mockReturnValue(
      new Promise(() => {
        // Never settles.
      })
    );
    const runAfterResponse = vi.fn();

    const loading = load(runAfterResponse);
    await vi.advanceTimersByTimeAsync(5000);

    await expect(loading).resolves.toContain("still being processed");
    expect(runAfterResponse).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("does not wait for a file that was already tried", async () => {
    vi.mocked(getProjectFileEntries).mockResolvedValue([
      entry({ status: "failed" }),
    ]);
    vi.mocked(fetchAttachmentBytes).mockReturnValue(
      new Promise(() => {
        // Never settles.
      })
    );
    const runAfterResponse = vi.fn();

    await expect(load(runAfterResponse)).resolves.toContain(
      "could not be read"
    );

    expect(runAfterResponse).toHaveBeenCalledOnce();
    expect(getProjectFileEntries).toHaveBeenCalledOnce();
  });

  it("is absent, not an error, when the files cannot be listed", async () => {
    vi.mocked(getProjectFileEntries).mockRejectedValue(new Error("down"));

    await expect(load()).resolves.toBeUndefined();
  });
});
