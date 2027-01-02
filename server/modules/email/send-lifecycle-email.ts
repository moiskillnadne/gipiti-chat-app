import type { EmailKind } from "@/server/db/schema";
import { emailConfig, resend } from "@/server/integrations/resend/client";
import type { RenderedEmail } from "./layout/render-email";
import { maskEmail } from "./mask-email";

export type SendLifecycleEmailParams = {
  to: string;
  email: RenderedEmail;
  /** The same key for the same letter to the same person: it goes out once. */
  idempotencyKey: string;
} & (
  | { kind: "welcome" }
  | {
      kind: Exclude<EmailKind, "welcome">;
      /** The API route that unsubscribes on a POST, not the page. */
      oneClickUnsubscribeUrl: string;
    }
);

export type SendLifecycleEmailResult =
  | { status: "sent"; id: string }
  | {
      status: "failed";
      errorName: string;
      isRetryable: boolean;
      /**
       * `account`: our key, domain or quota. No other letter would go out
       * either, so the caller stops its run.
       */
      scope: "account" | "letter";
      /** The key was used before: this letter has gone out already. */
      isSentBefore: boolean;
    };

/** The key, or what it may do: a wrong key answers 401 or 403. */
const ACCOUNT_STATUSES = new Set([401, 403]);
const QUOTA_ERRORS = new Set([
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
]);

/** A 409 has two meanings, so these two go by name. */
const IN_FLIGHT_ERROR = "concurrent_idempotent_requests";
/** The same key with another body: the first letter is the one that counts. */
const SENT_BEFORE_ERROR = "invalid_idempotent_request";

/**
 * The status decides, as one name stands for several causes. Without a status
 * no answer came (a timeout or a network failure).
 */
const isRetryableError = (name: string, statusCode: number | null): boolean =>
  name === IN_FLIGHT_ERROR ||
  statusCode === null ||
  ACCOUNT_STATUSES.has(statusCode) ||
  statusCode === 429 ||
  statusCode >= 500;

const getErrorScope = (
  name: string,
  statusCode: number | null
): "account" | "letter" =>
  QUOTA_ERRORS.has(name) ||
  (statusCode !== null && ACCOUNT_STATUSES.has(statusCode))
    ? "account"
    : "letter";

const getUnsubscribeHeaders = (
  params: SendLifecycleEmailParams
): Record<string, string> | undefined =>
  params.kind === "welcome"
    ? undefined
    : {
        "List-Unsubscribe": `<${params.oneClickUnsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      };

/** Never throws, and logs neither the address nor Resend's message. */
export const sendLifecycleEmail = async (
  params: SendLifecycleEmailParams
): Promise<SendLifecycleEmailResult> => {
  const { to, email, kind, idempotencyKey } = params;
  const logContext = `${kind} to ${maskEmail(to)}`;

  try {
    const response = await resend.emails.send(
      {
        from: `${emailConfig.appName} <${emailConfig.from}>`,
        replyTo: emailConfig.supportEmail,
        to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: getUnsubscribeHeaders(params),
      },
      { idempotencyKey }
    );

    if (!response.error) {
      return { status: "sent", id: response.data.id };
    }

    const { name, statusCode } = response.error;
    console.error(
      `[SendLifecycleEmail] Failed to send ${logContext}: ${name} (${statusCode})`
    );

    return {
      status: "failed",
      errorName: name,
      isRetryable: isRetryableError(name, statusCode),
      scope: getErrorScope(name, statusCode),
      isSentBefore: name === SENT_BEFORE_ERROR,
    };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error(
      `[SendLifecycleEmail] Failed to send ${logContext}: ${errorName}`
    );

    return {
      status: "failed",
      errorName,
      isRetryable: true,
      scope: "letter",
      isSentBefore: false,
    };
  }
};
