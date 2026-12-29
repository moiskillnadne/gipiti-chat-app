import { emailConfig } from "@/server/integrations/resend/client";

const content = {
  subject: "Код для входа в GIPITI",
  bodyText:
    "Введите этот код на странице входа, чтобы подтвердить, что почта ваша:",
  expiryNotice: "Код действует 30 минут.",
  ignoreText:
    "Если вы не входили в GIPITI, просто проигнорируйте письмо и никому не называйте код.",
  supportText: "Нужна помощь? Напишите нам:",
};

export const getSignInCodeSubject = (): string => content.subject;

export const getSignInCodeHtml = (code: string): string =>
  `
<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${content.subject}</title>
</head>
<body style="margin: 0; padding: 32px 16px; background-color: #f6f6f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1a1a1a;">
  <div style="max-width: 480px; margin: 0 auto; padding: 32px; background-color: #ffffff; border-radius: 8px;">
    <h1 style="margin: 0 0 16px; font-size: 22px;">${content.subject}</h1>
    <p style="font-size: 16px; line-height: 24px;">${content.bodyText}</p>
    <p style="margin: 24px 0; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 8px; font-family: monospace;">${code}</p>
    <p style="font-size: 14px; line-height: 20px; color: #6a6a6a;">${content.expiryNotice}</p>
    <p style="font-size: 14px; line-height: 20px; color: #6a6a6a;">${content.ignoreText}</p>
    <p style="font-size: 14px; line-height: 20px; color: #8a8a8a;">${content.supportText} ${emailConfig.supportEmail}</p>
  </div>
</body>
</html>
  `.trim();

export const getSignInCodeText = (code: string): string =>
  `
${content.subject}

${content.bodyText}

${code}

${content.expiryNotice}
${content.ignoreText}

${content.supportText} ${emailConfig.supportEmail}
  `.trim();
