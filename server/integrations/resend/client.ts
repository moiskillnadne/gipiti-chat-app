import { Resend } from "resend";

// Initialize Resend client
// Throws an error if RESEND_API_KEY is not configured
const resendApiKey = process.env.RESEND_API_KEY;

if (!resendApiKey) {
  throw new Error(
    "RESEND_API_KEY is not configured. Please add it to your environment variables."
  );
}

const appUrl = process.env.NEXT_PUBLIC_APP_URL;

if (!appUrl) {
  throw new Error(
    "NEXT_PUBLIC_APP_URL is not configured. Please add it to your environment variables."
  );
}

/** A send takes a second or two; registration and password reset wait for it. */
export const RESEND_TIMEOUT_MS = 15_000;

/**
 * The SDK has no time limit of its own. Every call goes through
 * `fetchRequest`, which turns an abort into its usual `{ error }` answer.
 */
class DeadlineResend extends Resend {
  override fetchRequest<T>(path: string, options: RequestInit = {}) {
    return super.fetchRequest<T>(path, {
      ...options,
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  }
}

export const resend = new DeadlineResend(resendApiKey);

// Webhook secret for verifying incoming webhooks (optional - only needed for receiving emails)
export const resendWebhookSecret = process.env.RESEND_WEBHOOK_SECRET;

// Email configuration
export const emailConfig = {
  // Sending differs from the mailbox: only the email.gipiti.ru subdomain is verified in Resend.
  from: "support@email.gipiti.ru",
  supportEmail: "support@gipiti.ru",
  // Never an email.gipiti.ru address: our own webhook receives that domain, so it would loop.
  forwardTo: "support@gipiti.ru",
  appName: "GIPITI",
  appUrl,
};
