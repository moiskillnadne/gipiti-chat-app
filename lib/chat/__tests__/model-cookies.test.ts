import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readBrowserCookie,
  serializeModelCookie,
  writeChatModelCookie,
  writeImageGenSettingCookies,
  writeThinkingSettingCookie,
  writeVideoGenSettingCookies,
} from "../model-cookies";

/** Records every assignment to `document.cookie`, as a browser would receive them. */
const writtenCookies: string[] = [];

beforeEach(() => {
  writtenCookies.length = 0;
  vi.stubGlobal("document", {
    set cookie(value: string) {
      writtenCookies.push(value);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("serializeModelCookie", () => {
  it("writes a site-wide session cookie", () => {
    expect(serializeModelCookie("chat-model", "gpt-6-sol")).toBe(
      "chat-model=gpt-6-sol; path=/; samesite=lax"
    );
  });

  it("encodes the value", () => {
    expect(serializeModelCookie("name", "a b;c=d/é")).toBe(
      `name=${encodeURIComponent("a b;c=d/é")}; path=/; samesite=lax`
    );
  });
});

describe("writeChatModelCookie", () => {
  it("writes the chat-model cookie", () => {
    writeChatModelCookie("gpt-6-sol");

    expect(writtenCookies).toEqual([
      "chat-model=gpt-6-sol; path=/; samesite=lax",
    ]);
  });
});

describe("writeThinkingSettingCookie", () => {
  it("writes the serialized setting under the model's name", () => {
    writeThinkingSettingCookie("gpt-6-sol", { type: "effort", value: "high" });

    expect(writtenCookies).toEqual([
      "thinking-v2-gpt-6-sol=high; path=/; samesite=lax",
    ]);
  });

  it("writes a budget setting as its number", () => {
    writeThinkingSettingCookie("m", { type: "budget", value: 2048 });

    expect(writtenCookies).toEqual([
      "thinking-v2-m=2048; path=/; samesite=lax",
    ]);
  });
});

describe("writeImageGenSettingCookies", () => {
  it("writes every defined field", () => {
    writeImageGenSettingCookies("m", {
      quality: "2K",
      aspectRatio: "1:1",
      style: "vivid",
    });

    expect(writtenCookies).toEqual([
      "image-quality-m=2K; path=/; samesite=lax",
      `image-aspect-m=${encodeURIComponent("1:1")}; path=/; samesite=lax`,
      "image-style-m=vivid; path=/; samesite=lax",
    ]);
  });

  it("writes nothing for undefined fields", () => {
    writeImageGenSettingCookies("m", { quality: "2K" });

    expect(writtenCookies).toEqual([
      "image-quality-m=2K; path=/; samesite=lax",
    ]);
  });

  it("writes nothing for an empty setting", () => {
    writeImageGenSettingCookies("m", {});

    expect(writtenCookies).toEqual([]);
  });
});

describe("writeVideoGenSettingCookies", () => {
  it("writes every defined field", () => {
    writeVideoGenSettingCookies("m", {
      aspectRatio: "16:9",
      duration: "5",
      resolution: "720p",
      mode: "pro",
    });

    expect(writtenCookies).toEqual([
      `video-aspect-m=${encodeURIComponent("16:9")}; path=/; samesite=lax`,
      "video-duration-m=5; path=/; samesite=lax",
      "video-resolution-m=720p; path=/; samesite=lax",
      "video-mode-m=pro; path=/; samesite=lax",
    ]);
  });

  it("writes nothing for undefined fields", () => {
    writeVideoGenSettingCookies("m", { duration: "10" });

    expect(writtenCookies).toEqual([
      "video-duration-m=10; path=/; samesite=lax",
    ]);
  });
});

describe("without a document", () => {
  it("does not throw on the server", () => {
    vi.unstubAllGlobals();

    expect(() => {
      writeChatModelCookie("m");
      writeThinkingSettingCookie("m", { type: "effort", value: "low" });
      writeImageGenSettingCookies("m", { quality: "2K" });
      writeVideoGenSettingCookies("m", { duration: "5" });
    }).not.toThrow();
  });
});

describe("readBrowserCookie", () => {
  it("reads and decodes a cookie by name", () => {
    vi.stubGlobal("document", {
      cookie: `other=1; image-aspect-m=${encodeURIComponent("16:9")}; last=x`,
    });

    expect(readBrowserCookie("image-aspect-m")).toBe("16:9");
  });

  it("does not match a cookie whose name only ends with the asked one", () => {
    vi.stubGlobal("document", { cookie: "x-chat-model=a" });

    expect(readBrowserCookie("chat-model")).toBeUndefined();
  });

  it("returns undefined for a missing cookie, a bad encoding and no document", () => {
    vi.stubGlobal("document", { cookie: "bad=%E0%A4%A" });

    expect(readBrowserCookie("missing")).toBeUndefined();
    expect(readBrowserCookie("bad")).toBeUndefined();

    vi.unstubAllGlobals();

    expect(readBrowserCookie("bad")).toBeUndefined();
  });
});
