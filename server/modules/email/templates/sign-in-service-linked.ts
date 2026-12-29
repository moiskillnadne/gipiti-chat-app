import { emailConfig } from "@/server/integrations/resend/client";

type LinkedLetter = {
  /** «Яндекс ID» or «VK ID»: our own words, never text of a service. */
  service: string;
  securityUrl: string;
  resetUrl: string;
};

const supportText = "Нужна помощь? Напишите нам:";

const paragraphsFor = (service: string): string[] => [
  `К вашему аккаунту GIPITI подключён вход через ${service}.`,
  "Если это были не вы, отключите этот способ в разделе «Вход и данные» и смените пароль или воспользуйтесь ссылкой «Забыли пароль».",
];

export const getSignInServiceLinkedSubject = (service: string): string =>
  `К аккаунту GIPITI подключён ${service}`;

export const getSignInServiceLinkedHtml = ({
  service,
  securityUrl,
  resetUrl,
}: LinkedLetter): string => {
  const subject = getSignInServiceLinkedSubject(service);
  const paragraphs = paragraphsFor(service)
    .map((text) => `<p style="font-size: 16px; line-height: 24px;">${text}</p>`)
    .join("\n    ");

  return `
<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 32px 16px; background-color: #f6f6f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1a1a1a;">
  <div style="max-width: 480px; margin: 0 auto; padding: 32px; background-color: #ffffff; border-radius: 8px;">
    <h1 style="margin: 0 0 16px; font-size: 22px;">${subject}</h1>
    ${paragraphs}
    <p style="font-size: 16px; line-height: 24px;"><a href="${securityUrl}">Вход и данные</a> · <a href="${resetUrl}">Забыли пароль</a></p>
    <p style="font-size: 14px; line-height: 20px; color: #8a8a8a;">${supportText} ${emailConfig.supportEmail}</p>
  </div>
</body>
</html>
  `.trim();
};

export const getSignInServiceLinkedText = ({
  service,
  securityUrl,
  resetUrl,
}: LinkedLetter): string =>
  `
${getSignInServiceLinkedSubject(service)}

${paragraphsFor(service).join("\n\n")}

Вход и данные: ${securityUrl}
Забыли пароль: ${resetUrl}

${supportText} ${emailConfig.supportEmail}
  `.trim();
