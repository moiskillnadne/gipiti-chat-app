import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { isStepCount, streamText, type ToolExecutionOptions, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import z from "zod/v4";
import { ToolFailedError, withSafeToolErrors } from "../with-safe-tool-errors";

const SECRET_TEXT = "DB host db-internal-7 refused the connection (code 7731)";
const CHAT_ID = "chat-1";

const buildOptions = (
  abortSignal?: AbortSignal
): ToolExecutionOptions<unknown> => ({
  toolCallId: "call-1",
  messages: [],
  abortSignal,
  context: undefined,
});

type ExecuteTool = {
  execute: (
    input: unknown,
    options: ToolExecutionOptions<unknown>
  ) => Promise<unknown>;
};

const getExecute = (tools: object, name: string): ExecuteTool["execute"] =>
  (tools as Record<string, ExecuteTool>)[name].execute;

describe("withSafeToolErrors", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("returns the output unchanged and passes the same input and options", async () => {
    // Arrange
    const execute = vi.fn(async () => ({ total: 4 }));
    const tools = withSafeToolErrors(
      { calc: tool({ inputSchema: z.object({ a: z.number() }), execute }) },
      { chatId: CHAT_ID }
    );
    const options = buildOptions();

    // Act
    const output = await getExecute(tools, "calc")({ a: 2 }, options);

    // Assert
    expect(output).toEqual({ total: 4 });
    expect(execute).toHaveBeenCalledWith({ a: 2 }, options);
  });

  it("turns a thrown error into a ToolFailedError with none of the original text", async () => {
    // Arrange
    const tools = withSafeToolErrors(
      {
        lookup: tool({
          inputSchema: z.object({}),
          execute: (): Promise<string> =>
            Promise.reject(new Error(SECRET_TEXT)),
        }),
      },
      { chatId: CHAT_ID }
    );

    // Act
    const failure = await getExecute(tools, "lookup")({}, buildOptions()).catch(
      (error: unknown) => error
    );

    // Assert
    expect(failure).toBeInstanceOf(ToolFailedError);
    expect((failure as Error).name).toBe("ToolFailedError");
    expect((failure as Error).message).toContain("lookup");
    expect((failure as Error).message).not.toContain("db-internal-7");
    expect((failure as Error).message).not.toContain("7731");
  });

  it("logs the original error with the tool name and the chat id", async () => {
    // Arrange
    const original = new Error(SECRET_TEXT);
    const tools = withSafeToolErrors(
      {
        lookup: tool({
          inputSchema: z.object({}),
          execute: (): Promise<string> => Promise.reject(original),
        }),
      },
      { chatId: CHAT_ID }
    );
    const logError = vi.spyOn(console, "error");

    // Act
    await getExecute(tools, "lookup")({}, buildOptions()).catch(() => null);

    // Assert
    expect(logError).toHaveBeenCalledWith("[tool] failed", {
      toolName: "lookup",
      chatId: CHAT_ID,
      error: original,
    });
  });

  it("turns an AbortError of a non-aborted turn into the safe error and logs it", async () => {
    // Arrange
    const abortError = new DOMException("stopped", "AbortError");
    const tools = withSafeToolErrors(
      {
        slow: tool({
          inputSchema: z.object({}),
          execute: (): Promise<string> => Promise.reject(abortError),
        }),
      },
      { chatId: CHAT_ID }
    );
    const logError = vi.spyOn(console, "error");

    // Act
    const failure = await getExecute(tools, "slow")({}, buildOptions()).catch(
      (error: unknown) => error
    );

    // Assert
    expect(failure).toBeInstanceOf(ToolFailedError);
    expect(logError).toHaveBeenCalledWith(
      "[tool] failed",
      expect.objectContaining({ toolName: "slow", error: abortError })
    );
  });

  it("rethrows any error unchanged once the abort signal has fired", async () => {
    // Arrange
    const original = new Error("socket closed");
    const controller = new AbortController();
    controller.abort();
    const tools = withSafeToolErrors(
      {
        slow: tool({
          inputSchema: z.object({}),
          execute: (): Promise<string> => Promise.reject(original),
        }),
      },
      { chatId: CHAT_ID }
    );

    // Act
    const failure = await getExecute(tools, "slow")(
      {},
      buildOptions(controller.signal)
    ).catch((error: unknown) => error);

    // Assert
    expect(failure).toBe(original);
  });

  it("leaves a tool without execute untouched", () => {
    // Arrange
    const clientTool = tool({ inputSchema: z.object({}) });

    // Act
    const tools = withSafeToolErrors({ clientTool }, { chatId: CHAT_ID });

    // Assert
    expect(tools.clientTool).toBe(clientTool);
  });

  it("keeps the other properties of a wrapped tool", () => {
    // Arrange
    const inputSchema = z.object({ a: z.number() });
    const original = tool({
      description: "Adds numbers",
      inputSchema,
      execute: async () => 1,
    });

    // Act
    const tools = withSafeToolErrors({ calc: original }, { chatId: CHAT_ID });

    // Assert
    expect(tools.calc.description).toBe("Adds numbers");
    expect(tools.calc.inputSchema).toBe(inputSchema);
    expect(tools.calc.execute).not.toBe(original.execute);
  });

  it("turns a synchronous throw into the safe error", () => {
    // Arrange
    const tools = withSafeToolErrors(
      {
        calc: tool({
          inputSchema: z.object({}),
          execute: (): string => {
            throw new Error(SECRET_TEXT);
          },
        }),
      },
      { chatId: CHAT_ID }
    );

    // Act
    const run = (): Promise<unknown> =>
      getExecute(tools, "calc")({}, buildOptions());

    // Assert
    expect(run).toThrow(ToolFailedError);
  });

  it("keeps toModelOutput, outputSchema and onInputStart of a wrapped tool", () => {
    // Arrange
    const toModelOutput = vi.fn();
    const onInputStart = vi.fn();
    const outputSchema = z.object({ total: z.number() });
    const original = tool({
      inputSchema: z.object({}),
      outputSchema,
      toModelOutput,
      onInputStart,
      execute: () => ({ total: 1 }),
    });

    // Act
    const tools = withSafeToolErrors({ calc: original }, { chatId: CHAT_ID });

    // Assert
    expect(tools.calc.toModelOutput).toBe(toModelOutput);
    expect(tools.calc.outputSchema).toBe(outputSchema);
    expect(tools.calc.onInputStart).toBe(onInputStart);
  });

  it("replaces an error thrown while an async-generator tool is iterated", async () => {
    // Arrange
    const tools = withSafeToolErrors(
      {
        stream: tool({
          inputSchema: z.object({}),
          // biome-ignore lint/suspicious/useAwait: a generator that fails mid-way
          async *execute() {
            yield { step: 1 };
            throw new Error(SECRET_TEXT);
          },
        }),
      },
      { chatId: CHAT_ID }
    );
    const iterable = getExecute(tools, "stream")({}, buildOptions());

    // Act
    const seen: unknown[] = [];
    const failure = await (async () => {
      try {
        for await (const value of iterable as unknown as AsyncIterable<unknown>) {
          seen.push(value);
        }
      } catch (error) {
        return error;
      }
    })();

    // Assert
    expect(seen).toEqual([{ step: 1 }]);
    expect(failure).toBeInstanceOf(ToolFailedError);
  });
});

const ANY_URL_PATTERN = /.*/;

describe("withSafeToolErrors with the real streamText", () => {
  it("passes preliminary and final outputs of an async-generator tool unchanged", async () => {
    // Arrange
    let callCount = 0;
    const finish = (
      unified: "stop" | "tool-calls"
    ): LanguageModelV4StreamPart => ({
      type: "finish",
      finishReason: { unified, raw: unified },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
    });
    const model = new MockLanguageModelV4({
      supportedUrls: { "*/*": [ANY_URL_PATTERN] },
      doStream: () => {
        callCount += 1;
        const isFirstStep = callCount === 1;
        return Promise.resolve({
          stream: new ReadableStream<LanguageModelV4StreamPart>({
            start(controller) {
              controller.enqueue({ type: "stream-start", warnings: [] });
              if (isFirstStep) {
                controller.enqueue({
                  type: "tool-call",
                  toolCallId: "call-1",
                  toolName: "progress",
                  input: "{}",
                });
              } else {
                controller.enqueue({ type: "text-start", id: "t1" });
                controller.enqueue({
                  type: "text-delta",
                  id: "t1",
                  delta: "ok",
                });
                controller.enqueue({ type: "text-end", id: "t1" });
              }
              controller.enqueue(finish(isFirstStep ? "tool-calls" : "stop"));
              controller.close();
            },
          }),
        });
      },
    });
    const tools = withSafeToolErrors(
      {
        progress: tool({
          inputSchema: z.object({}),
          // biome-ignore lint/suspicious/useAwait: a generator without awaits
          async *execute() {
            yield { state: "working" };
            yield { state: "done" };
          },
        }),
      },
      { chatId: CHAT_ID }
    );

    // Act
    const result = streamText({
      model,
      prompt: "go",
      tools,
      stopWhen: isStepCount(3),
    });
    const toolParts: {
      type: string;
      output?: unknown;
      preliminary?: boolean;
    }[] = [];
    for await (const part of result.stream) {
      if (part.type === "tool-result") {
        toolParts.push(part as (typeof toolParts)[number]);
      }
    }

    // Assert
    expect(toolParts.map((part) => [part.output, part.preliminary])).toEqual([
      [{ state: "working" }, true],
      [{ state: "done" }, true],
      [{ state: "done" }, undefined],
    ]);
  });
});
