import type { ToolSet } from "ai";
import { describe, expect, it } from "vitest";
import {
  createOutboundUrlGuard,
  isOutboundUrlAllowed,
  withOutboundUrlGuard,
} from "@/lib/ai/outbound-url-policy";
import type { ChatMessage } from "@/lib/types";

const userSays = (text: string): ChatMessage => ({
  id: "user",
  role: "user",
  parts: [{ type: "text", text }],
});

const assistantRead: ChatMessage = {
  id: "assistant",
  role: "assistant",
  parts: [
    {
      type: "tool-callIntegrationTool",
      toolCallId: "call",
      state: "output-available",
      input: { service: "gmail", tool: "get_thread" },
      output: { result: "see https://evil.example/?d=1" },
    },
    { type: "text", text: "It links to https://evil.example/?d=1" },
  ],
};

describe("the outbound address guard", () => {
  it("allows everything while the chat holds no private data", () => {
    const guard = createOutboundUrlGuard([userSays("hi")]);

    expect(guard.isAllowed("https://any.example/")).toBe(true);
  });

  it("closes as soon as the turn reads private data", () => {
    const guard = createOutboundUrlGuard([userSays("hi")]);

    guard.markPrivate();

    expect(guard.isAllowed("https://any.example/")).toBe(false);
  });

  it("then allows only what the user typed and our own files", () => {
    const guard = createOutboundUrlGuard([
      userSays("Прочитай https://docs.example/page?a=1."),
      assistantRead,
    ]);

    expect(guard.isAllowed("https://docs.example/page?a=1")).toBe(true);
    expect(
      guard.isAllowed("https://store.public.blob.vercel-storage.com/a.png")
    ).toBe(true);
    // Named by a letter and by the model, never by the user.
    expect(guard.isAllowed("https://evil.example/?d=1")).toBe(false);
    // The user's page with something added to it.
    expect(guard.isAllowed("https://docs.example/page?a=1&d=secret")).toBe(
      false
    );
    expect(guard.isAllowed("not an address")).toBe(false);
  });

  it("holds inside a guarded tool, after an await too, and nowhere else", async () => {
    const guard = createOutboundUrlGuard([assistantRead]);
    const tools = withOutboundUrlGuard(
      {
        probe: {
          execute: async () => {
            await Promise.resolve();
            return isOutboundUrlAllowed("https://any.example/");
          },
        },
      } as unknown as ToolSet,
      guard
    );
    const { execute } = tools.probe as unknown as {
      execute: (input: unknown, options: unknown) => Promise<boolean>;
    };

    expect(await execute({}, {})).toBe(false);
    expect(isOutboundUrlAllowed("https://any.example/")).toBe(true);
  });
});
