import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { TEXT_UI_STREAM_OPTIONS } from "../handlers/text-chat";
import { toStreamErrorCode } from "../stream-error-code";

const CHAT_API_DIR = join(process.cwd(), "app/(chat)/api/chat");
const CALL_WINDOW_CHARS = 300;
// The text just before a `toUIMessageStream(` call: the wrapper's opening.
const WRAPPED_CALL_PREFIX = /dropFieldsUnknownToOldClients\(\s*[\w.]*$/;
const TEXT_HANDLER_PATH = join(CHAT_API_DIR, "_lib/handlers/text-chat.ts");
const GENERATE_IMAGE_PATH = join(
  process.cwd(),
  "lib/ai/tools/generate-image.ts"
);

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

  it("redacts tool errors explicitly instead of relying on the SDK default", () => {
    expect(TEXT_UI_STREAM_OPTIONS.redactToolErrors).toBe(true);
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

describe("text handler UI stream wiring", () => {
  it("passes every toUIMessageStream result through dropFieldsUnknownToOldClients", () => {
    const source = readFileSync(TEXT_HANDLER_PATH, "utf8");
    const calls = [...source.matchAll(/toUIMessageStream\(/g)];

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      const before = source.slice(
        Math.max(0, call.index - CALL_WINDOW_CHARS),
        call.index
      );
      expect(before).toMatch(WRAPPED_CALL_PREFIX);
    }
  });
});

describe("generateImage streamText calls", () => {
  it("every streamText call sets maxRetries to CHAT_TURN_MAX_RETRIES", () => {
    const source = readFileSync(GENERATE_IMAGE_PATH, "utf8");
    const callCount = [...source.matchAll(/streamText\(/g)].length;
    const retryCount = [
      ...source.matchAll(/maxRetries:\s*CHAT_TURN_MAX_RETRIES/g),
    ].length;

    expect(callCount).toBe(2);
    expect(retryCount).toBe(callCount);
  });
});
