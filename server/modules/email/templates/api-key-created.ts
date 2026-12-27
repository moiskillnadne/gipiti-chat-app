import { emailConfig } from "@/server/integrations/resend/client";

type ApiKeyCreatedEmailProps = {
  keyName: string;
  /** The masked key, never the full one. */
  displayKey: string;
  timestamp: Date;
  /** `<app url>/account/api-keys`. */
  keysUrl: string;
  /** `<app url>/forgot-password`. */
  resetUrl: string;
};

const content = {
  subject: "Создан новый API-ключ",
  heading: "В вашем аккаунте создан API-ключ",
  greeting: "Здравствуйте,",
  keyLabel: "Ключ:",
  timestampLabel: "Когда:",
  securityWarning: "Если это были не вы — отзовите ключ и смените пароль.",
  resetNote: "Сброс пароля отзывает все API-ключи аккаунта.",
  resetLinkText: "Сбросить пароль",
  buttonText: "Открыть API-ключи",
  neverSendKey:
    "Мы никогда не присылаем сам ключ по почте и не просим его сообщить.",
  supportText: "Есть вопросы? Свяжитесь с нашей службой поддержки.",
};

export const getApiKeyCreatedEmailSubject = (): string => content.subject;

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** Moscow time, whatever the server's own zone is. */
const formatTimestamp = (timestamp: Date): string =>
  `${timestamp.toLocaleString("ru-RU", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Moscow",
  })} МСК`;

export const getApiKeyCreatedEmailHtml = ({
  keyName,
  displayKey,
  timestamp,
  keysUrl,
  resetUrl,
}: ApiKeyCreatedEmailProps): string => {
  const formattedTimestamp = formatTimestamp(timestamp);
  // The name is the user's own text: it must not become markup.
  const safeKeyName = escapeHtml(keyName);

  return `
<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${content.subject}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f6f6f6;">
  <table role="presentation" style="width: 100%; border-collapse: collapse;">
    <tr>
      <td align="center" style="padding: 40px 0;">
        <table role="presentation" style="width: 600px; max-width: 100%; border-collapse: collapse; background-color: #ffffff; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">

          <!-- Header -->
          <tr>
            <td style="padding: 40px 40px 20px 40px; text-align: center;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 600; color: #1a1a1a;">
                ${content.heading}
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 0 40px 40px 40px;">
              <p style="margin: 0 0 24px 0; font-size: 16px; line-height: 24px; color: #4a4a4a;">
                ${content.greeting}
              </p>

              <!-- Key details -->
              <div style="margin: 24px 0; padding: 16px; background-color: #f0fdf4; border-left: 4px solid #10b981; border-radius: 4px;">
                <p style="margin: 0 0 8px 0; font-size: 14px; line-height: 20px; color: #166534;">
                  <strong>${content.keyLabel}</strong> ${safeKeyName} (${escapeHtml(displayKey)})
                </p>
                <p style="margin: 0; font-size: 14px; line-height: 20px; color: #166534;">
                  <strong>${content.timestampLabel}</strong> ${formattedTimestamp}
                </p>
              </div>

              <!-- Security Warning -->
              <div style="margin: 32px 0; padding: 20px; background-color: #fef2f2; border-left: 4px solid #ef4444; border-radius: 4px;">
                <p style="margin: 0 0 8px 0; font-size: 14px; line-height: 20px; color: #991b1b; font-weight: 500;">
                  ${content.securityWarning}
                </p>
                <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 20px; color: #991b1b;">
                  ${content.resetNote} <a href="${resetUrl}" style="color: #991b1b; text-decoration: underline;">${content.resetLinkText}</a>
                </p>
                <table role="presentation" style="margin: 0; width: 100%;">
                  <tr>
                    <td align="left">
                      <a href="${keysUrl}" style="display: inline-block; padding: 10px 20px; background-color: #ef4444; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 14px; font-weight: 500;">
                        ${content.buttonText}
                      </a>
                    </td>
                  </tr>
                </table>
              </div>

              <p style="margin: 0; font-size: 12px; line-height: 18px; color: #8a8a8a;">
                ${content.neverSendKey}
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 32px 40px; border-top: 1px solid #e6e6e6; text-align: center;">
              <p style="margin: 0; font-size: 14px; line-height: 20px; color: #8a8a8a;">
                ${content.supportText}
              </p>
              <p style="margin: 8px 0 0 0; font-size: 12px; line-height: 18px; color: #a0a0a0;">
                ${emailConfig.supportEmail}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
};

export const getApiKeyCreatedEmailText = ({
  keyName,
  displayKey,
  timestamp,
  keysUrl,
  resetUrl,
}: ApiKeyCreatedEmailProps): string =>
  `
${content.subject}

${content.greeting}

${content.heading}.

${content.keyLabel} ${keyName} (${displayKey})
${content.timestampLabel} ${formatTimestamp(timestamp)}

${content.securityWarning}
${content.resetNote} ${content.resetLinkText}: ${resetUrl}

${content.buttonText}: ${keysUrl}

${content.neverSendKey}

${content.supportText}
${emailConfig.supportEmail}
  `.trim();
