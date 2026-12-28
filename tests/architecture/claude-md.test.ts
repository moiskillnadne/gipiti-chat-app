import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = process.cwd();
const MEMORY_FILE_NAME = "CLAUDE.md";
/** The root file is loaded into every agent session, so it has a size budget. */
const ROOT_MAX_BYTES = 20_480;
const SKIPPED_FOLDERS = new Set(["node_modules", "test-results"]);
const MARKDOWN_PATH_PATTERN = /`([^`]+\.md)`/g;

const listNestedMemoryFiles = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      // Dot folders hold builds and other worktrees of this repository.
      const isSkipped =
        entry.name.startsWith(".") || SKIPPED_FOLDERS.has(entry.name);
      return isSkipped ? [] : listNestedMemoryFiles(path);
    }
    const isNested = entry.name === MEMORY_FILE_NAME && folder !== REPO_ROOT;
    return isNested ? [relative(REPO_ROOT, path)] : [];
  });

const rootFile = readFileSync(join(REPO_ROOT, MEMORY_FILE_NAME), "utf8");

const filesInRootTable = rootFile
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .flatMap((line) =>
    [...line.matchAll(MARKDOWN_PATH_PATTERN)].map(([, path]) => path)
  );

describe("CLAUDE.md files", () => {
  it(`keeps the root file within ${ROOT_MAX_BYTES} bytes`, () => {
    // A fact about one area belongs to that area's nested file.
    expect(Buffer.byteLength(rootFile)).toBeLessThanOrEqual(ROOT_MAX_BYTES);
  });

  it("names every nested file in the root table", () => {
    const unnamed = listNestedMemoryFiles(REPO_ROOT).filter(
      (path) => !filesInRootTable.includes(path)
    );

    expect(unnamed).toEqual([]);
  });

  it("names only files that exist in the root table", () => {
    const missing = filesInRootTable.filter(
      (path) => !existsSync(join(REPO_ROOT, path))
    );

    expect(filesInRootTable.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
