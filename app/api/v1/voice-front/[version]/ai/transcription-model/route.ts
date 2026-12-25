import { upgradeWebSocket } from "@vercel/functions";

import { relayVoiceSocket } from "@/server/integrations/gateway-stt/voice-relay";
import { resolveVoiceRelayTarget } from "@/server/integrations/gateway-stt/voice-relay-target";
import { VOICE_STT_MODEL } from "@/server/modules/voice/voice-config";

// A recording is up to 180 s; the relay closes the socket at 200 s.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * The dictation WebSocket of a visitor in Russia: nginx sends it here instead
 * of to the gateway (`docs/ops/ru-front-voice.md`). There is no auth of its
 * own: the gateway checks the single-use token the client offers as a
 * subprotocol, which `ws` answers by selecting the first one offered.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ version: string }> }
): Promise<Response> {
  const { version } = await params;
  const target = resolveVoiceRelayTarget({
    request,
    version,
    allowedModelId: VOICE_STT_MODEL.id,
  });
  if (!target) {
    return new Response("Not found", { status: 404 });
  }

  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Upgrade required", {
      status: 426,
      headers: { Upgrade: "websocket" },
    });
  }

  return await upgradeWebSocket((client) => {
    relayVoiceSocket({ client, target });
  });
}
