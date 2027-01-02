/** What the pages of a letter's link ask of `POST /api/email/link`. */
export const LINK_ACTIONS = [
  "unsubscribe",
  "resubscribe",
  "subscribe",
] as const;

export type LinkAction = (typeof LINK_ACTIONS)[number];

export type LinkActionResponse =
  /** `canResubscribe` comes with an unsubscribe: offer to take it back. */
  | { kind: "done"; maskedEmail: string; canResubscribe?: boolean }
  /** The link does not work: no token, a wrong one, or no account behind it. */
  | { kind: "bad_link" }
  | { kind: "failed" };

export const LINK_ACTION_PATH = "/api/email/link";
const REQUEST_TIMEOUT_MS = 20_000;

/** Never rejects: a lost connection is `failed`. The token stays in its cookie. */
export const postLinkAction = async (
  action: LinkAction,
  textVersion?: string
): Promise<LinkActionResponse> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(LINK_ACTION_PATH, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        action,
        ...(textVersion && { textVersion }),
      }),
      signal: controller.signal,
    });
    const result = (await response.json()) as LinkActionResponse;

    return result.kind === "done" || result.kind === "bad_link"
      ? result
      : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  } finally {
    clearTimeout(timer);
  }
};
