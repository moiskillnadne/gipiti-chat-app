import type { gateway } from "@ai-sdk/gateway";
import type { InferToolOutput } from "ai";

// The package does not export the tool's own types; these are read off it.
type ExaSearchTool = ReturnType<typeof gateway.tools.exaSearch>;

export type ExaSearchConfig = NonNullable<
  Parameters<typeof gateway.tools.exaSearch>[0]
>;

export type ExaSearchResult = Extract<
  InferToolOutput<ExaSearchTool>,
  { results: unknown }
>["results"][number];
