import { withTimeLimit } from "./with-time-limit";

const SEND_TIME_LIMIT_MS = 3000;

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
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // No parse mode: the text is sent as it is, nothing needs escaping.
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(SEND_TIME_LIMIT_MS),
      }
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
      SEND_TIME_LIMIT_MS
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

/** Telegram when it is set up, otherwise (or when it fails) e-mail to the owner. */
export const deliverOpsAlert = async ({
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
