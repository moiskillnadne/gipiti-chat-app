/** The gateway's own WebSocket host; the relay connects nowhere else. */
const GATEWAY_WEBSOCKET_ORIGIN = "wss://ai-gateway.vercel.sh";

/** nginx sets it; without it the relay does not exist. */
const FRONT_HEADER = "x-gipiti-front";
const PROTOCOL_HEADER = "sec-websocket-protocol";
const VERSION_PATTERN = /^v\d+$/;
const MODEL_QUERY = "ai-model-id";

export type VoiceRelayTarget = {
  /** The gateway's streaming transcription URL. */
  url: string;
  /**
   * The subprotocols the client offered, in its order. They carry the
   * single-use token: never log them.
   */
  protocols: string[];
};

/**
 * Where a socket asking our front goes, or null when this is not a request the
 * relay serves: no `x-gipiti-front: 1`, a path version that is not `v<N>`, or
 * a model other than the dictation's. Only `ai-model-id` of the query is
 * passed on.
 */
export const resolveVoiceRelayTarget = ({
  request,
  version,
  allowedModelId,
}: {
  request: Request;
  version: string;
  allowedModelId: string;
}): VoiceRelayTarget | null => {
  if (request.headers.get(FRONT_HEADER) !== "1") {
    return null;
  }
  const modelId = new URL(request.url).searchParams.get(MODEL_QUERY);
  if (!VERSION_PATTERN.test(version) || modelId !== allowedModelId) {
    return null;
  }

  const url = new URL(
    `/${version}/ai/transcription-model`,
    GATEWAY_WEBSOCKET_ORIGIN
  );
  url.searchParams.set(MODEL_QUERY, modelId);
  const protocols = (request.headers.get(PROTOCOL_HEADER) ?? "")
    .split(",")
    .map((protocol) => protocol.trim())
    .filter((protocol) => protocol.length > 0);

  return { url: url.toString(), protocols };
};
