import { GATEWAY_PATHS } from "@/server/integrations/ai-gateway/gateway-http";
import type { GenerationRoute } from "@/server/modules/public-api/handle-generation";

export const CHAT_COMPLETIONS_ROUTE: GenerationRoute = {
  name: "/v1/chat/completions",
  upstreamPath: GATEWAY_PATHS.chatCompletions,
  allowedShapes: ["chat"],
};

export const RESPONSES_ROUTE: GenerationRoute = {
  name: "/v1/responses",
  upstreamPath: GATEWAY_PATHS.responses,
  allowedShapes: ["responses"],
};

/** Cursor sends either shape to its chat completions URL. */
export const CURSOR_CHAT_COMPLETIONS_ROUTE: GenerationRoute = {
  name: "/cursor/v1/chat/completions",
  upstreamPath: GATEWAY_PATHS.cursorChatCompletions,
  allowedShapes: ["chat", "responses"],
};
