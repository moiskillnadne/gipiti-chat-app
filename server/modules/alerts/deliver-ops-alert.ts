import { withTimeLimit } from "./with-time-limit";

const TELEGRAM_TIME_LIMIT_MS = 3000;
/** Longer: the e-mail is the last resort and nobody waits for it. */
const EMAIL_TIME_LIMIT_MS = 8000;

/**
 * The URL holds the bot token and both tracers record URLs: `opentelemetry`
 * switches off the span of `@vercel/otel`, `next.internal` the one of Next.
 */
type UntracedRequestInit = RequestInit & {
  opentelemetry: { ignore: boolean };
  next: { internal: boolean };
};

const UNTRACED: Pick<UntracedRequestInit, "opentelemetry" | "next"> = {
  opentelemetry: { ignore: true },
  next: { internal: true },
};

export type OpsAlertChannel = "telegram" | "email";

const logFailure = (channel: OpsAlertChannel, reason: string): void => {
  // Never the error itself: a failed fetch may quote the URL with the bot token.
  console.error("[ops-alert] delivery failed", { channel, reason });
};

const sendToTelegram = async (text: string): Promise<boolean> => {
  const token = process.env.OPS_ALERT_TELEGRAM_BOT_TOKEN;
  const chatId = process.env.OPS_ALERT_TELEGRAM_CHAT_ID;
  if (!(token && chatId)) {
    return false;
  }

  try {
    const request: UntracedRequestInit = {
      ...UNTRACED,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // No parse mode: the text is sent as it is, nothing needs escaping.
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(TELEGRAM_TIME_LIMIT_MS),
    };
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      request
    );
    if (!response.ok) {
      logFailure("telegram", `http_${response.status}`);
    }

    return response.ok;
  } catch (error) {
    logFailure("telegram", error instanceof Error ? error.name : "unknown");
    return false;
  }
};

const sendByEmail = async (subject: string, text: string): Promise<boolean> => {
  try {
    // Loaded here: the client throws at import without its env variables.
    const { emailConfig, resend } = await import(
      "@/server/integrations/resend/client"
    );
    const { error } = await withTimeLimit(
      resend.emails.send({
        from: emailConfig.from,
        to: emailConfig.forwardTo,
        subject,
        text,
      }),
      EMAIL_TIME_LIMIT_MS
    );
    if (error) {
      logFailure("email", error.name);
    }

    return !error;
  } catch (error) {
    logFailure("email", error instanceof Error ? error.name : "unknown");
    return false;
  }
};

/** How long to wait before the one retry of a delivery. */
const DELIVERY_RETRY_DELAY_MS = 1000;

/** Telegram when it is set up, otherwise (or when it fails) e-mail to the owner. */
const deliverOpsAlert = async ({
  subject,
  text,
}: {
  subject: string;
  text: string;
}): Promise<OpsAlertChannel | null> => {
  if (await sendToTelegram(text)) {
    return "telegram";
  }

  return (await sendByEmail(subject, text)) ? "email" : null;
};

/** A delivery tried twice; null when nothing could be sent. */
export const deliverOpsAlertWithRetry = async (content: {
  subject: string;
  text: string;
}): Promise<OpsAlertChannel | null> => {
  const channel = await deliverOpsAlert(content);
  if (channel) {
    return channel;
  }
  await new Promise((resolve) => setTimeout(resolve, DELIVERY_RETRY_DELAY_MS));

  return await deliverOpsAlert(content);
};
