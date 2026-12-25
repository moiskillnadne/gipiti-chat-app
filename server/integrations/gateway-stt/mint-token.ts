import "server-only";

// Mints single-use tokens for streaming transcription through the AI SDK's
// gateway provider. Credentials come from the environment like the rest of the
// app (`AI_GATEWAY_STT_API_KEY`, falling back to `AI_GATEWAY_API_KEY`). Minting
// a client secret needs a real Gateway API key: the OIDC token chat uses on
// Vercel is refused, so the provider here is built from the key, never the
// default `gateway`. `ai` is loaded with a dynamic import inside `mintSttToken`:
// this module is reachable from the v1 router, and a static import would load
// the SDK's transcription code on every /api/v1 request.

/** Waiting longer than this for the gateway fails the start. */
const MINT_TIMEOUT_MS = 5000;

const MS_PER_SECOND = 1000;

export type MintedSttToken =
  | {
      status: "minted";
      /** Single-use `vcst_` client secret; never log it. */
      token: string;
      /** The WebSocket URL of the streaming transcription surface. */
      url: string;
      expiresAt: Date;
    }
  /** No Gateway API key is set, so the gateway was not called. */
  | { status: "not_configured" }
  | { status: "failed" };

/**
 * The Gateway API key for speech to text (minting, and transcribing a finished
 * recording): the dedicated one, else the general one so
 * local development works with a single key. Read at call time, never at
 * import. Empty and whitespace-only values count as unset.
 */
export const resolveSttApiKey = (): string | undefined =>
  process.env.AI_GATEWAY_STT_API_KEY?.trim() ||
  process.env.AI_GATEWAY_API_KEY?.trim() ||
  undefined;

class MintTimeoutError extends Error {
  constructor() {
    super(`Minting a transcription token took over ${MINT_TIMEOUT_MS} ms`);
    this.name = "MintTimeoutError";
  }
}

/**
 * Rejects after `MINT_TIMEOUT_MS`. The SDK's `getToken` takes no abort signal,
 * so the call is raced; a late answer is simply dropped.
 */
const timeoutAfterMint = (): {
  promise: Promise<never>;
  cancel: () => void;
} => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new MintTimeoutError()), MINT_TIMEOUT_MS);
  });

  return { promise, cancel: () => clearTimeout(timer) };
};

/**
 * Mints a short-lived, single-use token a browser uses to open the gateway's
 * streaming transcription WebSocket for exactly one model, without holding the
 * gateway credential. The token limits connecting only, not the session's
 * length. Without a key it answers `not_configured` and does not call the
 * gateway. A failure (gateway error, timeout) is a result, never a throw; the
 * log carries the error's name and message, never the token.
 */
export const mintSttToken = async ({
  modelId,
  ttlSeconds,
}: {
  modelId: string;
  ttlSeconds: number;
}): Promise<MintedSttToken> => {
  const apiKey = resolveSttApiKey();
  if (!apiKey) {
    console.error(
      "[gateway-stt] neither AI_GATEWAY_STT_API_KEY nor AI_GATEWAY_API_KEY is set; voice dictation cannot mint tokens"
    );

    return { status: "not_configured" };
  }

  const timeout = timeoutAfterMint();

  try {
    const { createGateway } = await import("ai");
    const gateway = createGateway({ apiKey });
    const minted = await Promise.race([
      gateway.experimental_transcription.getToken({
        model: modelId,
        expiresAfterSeconds: ttlSeconds,
      }),
      timeout.promise,
    ]);

    const expiresAt =
      minted.expiresAt === undefined
        ? new Date(Date.now() + ttlSeconds * MS_PER_SECOND)
        : new Date(minted.expiresAt * MS_PER_SECOND);

    return {
      status: "minted",
      token: minted.token,
      url: minted.url,
      expiresAt,
    };
  } catch (error) {
    console.error("[gateway-stt] minting a transcription token failed", {
      modelId,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : "unknown",
    });

    return { status: "failed" };
  } finally {
    timeout.cancel();
  }
};
