import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { TEXT_UI_STREAM_OPTIONS } from "../handlers/text-chat";
import { toStreamErrorCode } from "../stream-error-code";

const CHAT_API_DIR = join(process.cwd(), "app/(chat)/api/chat");
const CALL_WINDOW_CHARS = 300;

const listSourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return entry === "__tests__" ? [] : listSourceFiles(path);
    }
    return path.endsWith(".ts") ? [path] : [];
  });

describe("text chat UI stream options", () => {
  it("sends error chunks through the code classifier", () => {
    expect(TEXT_UI_STREAM_OPTIONS.onError).toBe(toStreamErrorCode);
  });
});

describe("toUIMessageStream calls in the chat API", () => {
  it("every call passes an onError (directly or through the shared options)", () => {
    const offenders = listSourceFiles(CHAT_API_DIR).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      return [...source.matchAll(/toUIMessageStream\(/g)]
        .map((match) =>
          source.slice(match.index, match.index + CALL_WINDOW_CHARS)
        )
        .filter(
          (call) =>
            !(call.includes("onError") || call.includes("_STREAM_OPTIONS"))
        )
        .map(() => path);
    });

    expect(offenders).toEqual([]);
  });
});
