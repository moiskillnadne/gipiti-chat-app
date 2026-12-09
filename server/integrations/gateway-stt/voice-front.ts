import { readFrontUrl } from "@/server/http/front-url";

const TRANSCRIPTION_SUFFIX = "/transcription-model";

let hasWarnedUnexpectedMintedUrl = false;

/**
 * The base URL our proxy forwards the transcription WebSocket from
 * (`VOICE_GATEWAY_FRONT_URL`, e.g. `https://gipiti.ru/_ai-gateway`), or null
 * when unset or invalid. Read at call time.
 */
export const getVoiceGatewayFrontUrl = (): string | null =>
  readFrontUrl(
    "VOICE_GATEWAY_FRONT_URL",
    "[voice]",
    "dictation goes to the gateway directly"
  );

const warnUnexpectedMintedUrl = (): void => {
  if (hasWarnedUnexpectedMintedUrl) {
    return;
  }

  hasWarnedUnexpectedMintedUrl = true;
  // The URL is not printed: it is the SDK's, but nothing here needs it.
  console.warn(
    "[voice] the minted transcription URL does not end in /transcription-model; " +
      "the front is not used and dictation goes to the gateway directly."
  );
};

/**
 * Turns the URL the SDK minted the token for
 * (`wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=x`) into
 * the `baseURL` a client gives `createGateway` to reach the same endpoint
 * through our front (`https://gipiti.ru/_ai-gateway/v4/ai`). The path's
 * version comes from the server's SDK, which builds the minted URL locally;
 * within one deploy that is the same bundle as the client's. A tab opened
 * before a deploy that changes the SDK's path version gets the new version's
 * path; the nginx regex accepts any `v[0-9]+`. Null when the URL is unparsable or does not end in
 * `/transcription-model` (the client then goes direct).
 */
export const toFrontGatewayBaseUrl = (
  mintedUrl: string,
  frontUrl: string
): string | null => {
  let pathname: string;
  try {
    pathname = new URL(mintedUrl).pathname;
  } catch {
    warnUnexpectedMintedUrl();
    return null;
  }

  if (!pathname.endsWith(TRANSCRIPTION_SUFFIX)) {
    warnUnexpectedMintedUrl();
    return null;
  }

  return `${frontUrl}${pathname.slice(0, -TRANSCRIPTION_SUFFIX.length)}`;
};
