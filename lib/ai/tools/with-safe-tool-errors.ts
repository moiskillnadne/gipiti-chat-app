import type { ToolExecutionOptions, ToolSet } from "ai";

/**
 * What the model and the UI both see when a tool throws. The text is static
 * and holds only our own tool name: never a provider's or a database's text.
 */
export class ToolFailedError extends Error {
  constructor(toolName: string) {
    super(
      `The ${toolName} tool failed to run. Tell the user it did not work ` +
        "and do not claim to have produced a result."
    );
    this.name = "ToolFailedError";
  }
}

type ToolContext = {
  chatId: string;
};

type LooseExecute = (
  input: unknown,
  options: ToolExecutionOptions<unknown>
) => unknown;

const isAsyncIterable = (value: unknown): value is AsyncIterable<unknown> =>
  typeof (value as { [Symbol.asyncIterator]?: unknown } | null)?.[
    Symbol.asyncIterator
  ] === "function";

/**
 * Not async on purpose: the SDK checks whether the value `execute` returns is
 * an async iterable (preliminary results), so that value must reach it as is.
 */
const wrapExecute = (
  toolName: string,
  tool: object,
  execute: LooseExecute,
  { chatId }: ToolContext
): LooseExecute => {
  return (input, options) => {
    const fail = (error: unknown): never => {
      // A stop is not a tool failure: the SDK handles it as an abort. Any
      // other error, even an AbortError of the tool's own timeout, is one.
      if (options.abortSignal?.aborted === true) {
        throw error;
      }
      console.error("[tool] failed", { toolName, chatId, error });
      throw new ToolFailedError(toolName);
    };

    let result: unknown;
    try {
      result = execute.call(tool, input, options);
    } catch (error) {
      return fail(error);
    }
    if (isAsyncIterable(result)) {
      // biome-ignore lint/suspicious/useAwait: `yield*` awaits the inner iterable
      return (async function* wrapped() {
        try {
          yield* result;
        } catch (error) {
          fail(error);
        }
      })();
    }
    return Promise.resolve(result).catch(fail);
  };
};

/**
 * Wraps the `execute` of every tool so a thrown error reaches the model and the
 * UI as one safe message (`ToolFailedError`) while the real error is logged on
 * the server. With the SDK's `redactToolErrors: false` the UI then gets the
 * same text the model received. Async-iterable (streaming) executes are
 * supported: errors thrown while iterating are replaced the same way. Tools
 * without `execute` (provider or client tools) are returned as they are.
 * Errors after a stop (aborted signal) are rethrown unchanged.
 */
export const withSafeToolErrors = <T extends ToolSet>(
  tools: T,
  context: ToolContext
): T => {
  const wrappedEntries = Object.entries(tools).map(([toolName, tool]) => {
    // A tool that is not an object (a stubbed value) is passed through.
    const execute =
      typeof tool === "object" && tool !== null
        ? (tool as { execute?: unknown }).execute
        : undefined;
    if (typeof execute !== "function") {
      return [toolName, tool] as const;
    }
    return [
      toolName,
      {
        ...tool,
        execute: wrapExecute(toolName, tool, execute as LooseExecute, context),
      },
    ] as const;
  });

  // Cast: `Object.entries` loses the per-key tool types of `T`, and the
  // wrapped `execute` keeps the original's input and output at run time, so
  // the rebuilt object has the same shape as `T`.
  return Object.fromEntries(wrappedEntries) as T;
};
