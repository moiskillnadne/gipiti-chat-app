import "server-only";

// The only server file that imports the second AI SDK major (the `ai-v7`
// alias); streaming transcription tokens exist only there. Chat stays on `ai`
// 6. Credentials come from the environment like the rest of the app
// (`AI_GATEWAY_API_KEY`, or the OIDC token on Vercel). It is imported lazily
// inside `mintSttToken`: this module is reachable from the v1 router, and a
// static import would load ai@7 on every /api/v1 request.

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
  | { status: "failed" };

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
 * length. A failure (gateway error, timeout) is a result, never a throw; the
 * log carries the error's name and message, never the token.
 */
export const mintSttToken = async ({
  modelId,
  ttlSeconds,
}: {
  modelId: string;
  ttlSeconds: number;
}): Promise<MintedSttToken> => {
  const timeout = timeoutAfterMint();

  try {
    const { gateway } = await import("ai-v7");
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
