import { describe, expect, it } from "vitest";

import { resolveVoiceRelayTarget } from "@/server/integrations/gateway-stt/voice-relay-target";

const MODEL_ID = "microsoft/mai-transcribe-2-streaming";

const makeRequest = (
  headers: Record<string, string>,
  query = `?ai-model-id=${encodeURIComponent(MODEL_ID)}&extra=1`
): Request =>
  new Request(`https://gipiti.ru/api/v1/voice-front/v4${query}`, { headers });

const FRONT_HEADERS = {
  "x-gipiti-front": "1",
  "sec-websocket-protocol":
    "ai-gateway-transcription.v1, ai-gateway-auth.token",
  cookie: "session=1",
};

describe("resolveVoiceRelayTarget", () => {
  it("points at the gateway with the model query and the offered subprotocols only", () => {
    const target = resolveVoiceRelayTarget({
      request: makeRequest(FRONT_HEADERS),
      version: "v4",
      allowedModelId: MODEL_ID,
    });

    expect(target).toEqual({
      url: "wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=microsoft%2Fmai-transcribe-2-streaming",
      protocols: ["ai-gateway-transcription.v1", "ai-gateway-auth.token"],
    });
  });

  it.each([
    ["no front header", {}, "v4", undefined],
    ["a bad version", FRONT_HEADERS, "v4x", undefined],
    ["another model", FRONT_HEADERS, "v4", "?ai-model-id=openai/whisper-1"],
    ["no model", FRONT_HEADERS, "v4", ""],
  ])("serves nothing with %s", (_case, headers, version, query) => {
    const target = resolveVoiceRelayTarget({
      request: makeRequest(headers as Record<string, string>, query),
      version,
      allowedModelId: MODEL_ID,
    });

    expect(target).toBeNull();
  });
});
