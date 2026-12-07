import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/types";
import { stripThoughtSignature } from "../thought-signature";

type ChatPart = ChatMessage["parts"][number];

const asPart = (part: Record<string, unknown>): ChatPart => part as ChatPart;

const CARRIER_FIELDS = [
  "providerMetadata",
  "callProviderMetadata",
  "resultProviderMetadata",
] as const;

const PROVIDER_KEYS = ["google", "vertex"] as const;

describe("stripThoughtSignature", () => {
  describe.each(CARRIER_FIELDS)("signature in %s", (field) => {
    it.each(PROVIDER_KEYS)("is removed under the %s key", (providerKey) => {
      const part = asPart({
        type: "tool-webSearch",
        [field]: {
          [providerKey]: { thoughtSignature: "sig", itemId: "item-1" },
        },
      });

      const result = stripThoughtSignature(part) as Record<string, unknown>;

      expect(result[field]).toEqual({ [providerKey]: { itemId: "item-1" } });
    });
  });

  it("cleans all three carriers of one part and keeps unrelated fields", () => {
    const part = asPart({
      type: "tool-webSearch",
      toolCallId: "call-1",
      state: "output-available",
      callProviderMetadata: { google: { thoughtSignature: "a" } },
      resultProviderMetadata: { vertex: { thoughtSignature: "b" } },
      providerMetadata: { google: { thoughtSignature: "c" } },
    });

    const result = stripThoughtSignature(part);

    expect(result).toEqual({
      type: "tool-webSearch",
      toolCallId: "call-1",
      state: "output-available",
      callProviderMetadata: { google: {} },
      resultProviderMetadata: { vertex: {} },
      providerMetadata: { google: {} },
    });
  });

  it("keeps metadata of other providers next to the cleaned one", () => {
    const part = asPart({
      type: "text",
      text: "hi",
      providerMetadata: {
        google: { thoughtSignature: "sig" },
        openai: { itemId: "item-1" },
      },
    });

    const result = stripThoughtSignature(part) as Record<string, unknown>;

    expect(result.providerMetadata).toEqual({
      google: {},
      openai: { itemId: "item-1" },
    });
  });

  it("returns the same part when only resultProviderMetadata has no signature", () => {
    const part = asPart({
      type: "tool-webSearch",
      resultProviderMetadata: { openai: { itemId: "item-1" } },
    });

    expect(stripThoughtSignature(part)).toBe(part);
  });

  it("returns the same part when it has no metadata at all", () => {
    const part = asPart({ type: "text", text: "hi" });

    expect(stripThoughtSignature(part)).toBe(part);
  });

  it("handles a part with only resultProviderMetadata", () => {
    const part = asPart({
      type: "tool-webSearch",
      resultProviderMetadata: { google: { thoughtSignature: "sig" } },
    });

    const result = stripThoughtSignature(part) as Record<string, unknown>;

    expect(result).toEqual({
      type: "tool-webSearch",
      resultProviderMetadata: { google: {} },
    });
    expect("callProviderMetadata" in result).toBe(false);
  });

  it("does not change the input part", () => {
    const metadata = { google: { thoughtSignature: "sig" } };
    const part = asPart({
      type: "text",
      text: "hi",
      providerMetadata: metadata,
    });

    stripThoughtSignature(part);

    expect(metadata).toEqual({ google: { thoughtSignature: "sig" } });
  });
});
