/** A gateway language-model response in which the Exa tool ran once. */
export const exaResponse = ({
  output,
  isError = false,
  gateway = { cost: "0.0048" },
}: {
  output: unknown;
  isError?: boolean;
  gateway?: Record<string, unknown>;
}): Response =>
  Response.json({
    content: [
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "exa_search",
        input: "{}",
        providerExecuted: true,
      },
      {
        type: "tool-result",
        toolCallId: "call-1",
        toolName: "exa_search",
        result: output,
        isError,
        providerExecuted: true,
      },
      { type: "text", text: "ok" },
    ],
    finishReason: { unified: "stop" },
    usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
    providerMetadata: { gateway },
    warnings: [],
  });

export const exaResults = (
  ...results: Record<string, unknown>[]
): { requestId: string; results: Record<string, unknown>[] } => ({
  requestId: "request-1",
  results: results.map((result) => ({ id: "id", title: "Title", ...result })),
});

/** The query or address a request to the gateway carried. */
export const readPrompt = (init: RequestInit | undefined): string =>
  JSON.parse(String(init?.body)).prompt.at(-1).content[0].text;
