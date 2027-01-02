import { emailConfig, resend } from "@/server/integrations/resend/client";
import type { RenderedEmail } from "./layout/render-email";
import type { LifecycleEmailKind } from "./lifecycle/types";
import { maskEmail } from "./mask-email";

export type SendLifecycleEmailParams = {
  to: string;
  email: RenderedEmail;
  /** The same key for the same letter to the same person: it goes out once. */
  idempotencyKey: string;
} & (
  | { kind: "welcome" }
  | {
      kind: Exclude<LifecycleEmailKind, "welcome">;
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
      /** The key was used before: this letter has gone out already. */
      isSentBefore: boolean;
    };

/**
 * Failures that say nothing about the letter itself: it may go out later. A
 * wrong key is one of them, or a bad setting would drop letters for good.
 */
const RETRYABLE_ERRORS = new Set([
  "rate_limit_exceeded",
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
  "internal_server_error",
  "concurrent_idempotent_requests",
  "missing_api_key",
  "invalid_api_key",
  "restricted_api_key",
]);

/** The same key with another body: the first letter is the one that counts. */
const SENT_BEFORE_ERROR = "invalid_idempotent_request";

/**
 * The SDK reports a timeout, a network failure and an unreadable answer alike,
 * as `application_error`; only the status tells them apart.
 */
const isRetryableError = (name: string, statusCode: number | null): boolean =>
  RETRYABLE_ERRORS.has(name) ||
  (name === "application_error" &&
    (statusCode === null || statusCode === 429 || statusCode >= 500));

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
      isSentBefore: false,
    };
  }
};
