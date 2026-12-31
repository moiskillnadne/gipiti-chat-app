import { emailConfig } from "@/server/integrations/resend/client";

export type AccountDeletionLetter = {
  subject: string;
  html: string;
  text: string;
};

const SUPPORT_TEXT = "Нужна помощь? Напишите нам:";

const build = ({
  subject,
  paragraphs,
  code,
}: {
  subject: string;
  paragraphs: string[];
  code?: string;
}): AccountDeletionLetter => {
  const support = `${SUPPORT_TEXT} ${emailConfig.supportEmail}`;
  const codeHtml = code
    ? `<p style="margin: 24px 0; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 8px; font-family: monospace;">${code}</p>`
    : "";
  const [lead, ...rest] = paragraphs;
  const toHtml = (paragraph: string): string =>
    `<p style="font-size: 16px; line-height: 24px;">${paragraph}</p>`;

  return {
    subject,
    html: `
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
    ${toHtml(lead)}
    ${codeHtml}
    ${rest.map(toHtml).join("\n    ")}
    <p style="font-size: 14px; line-height: 20px; color: #8a8a8a;">${support}</p>
  </div>
</body>
</html>
    `.trim(),
    text: [subject, lead, ...(code ? [code] : []), ...rest, support].join(
      "\n\n"
    ),
  };
};

export const buildAccountDeletionCodeLetter = (
  code: string
): AccountDeletionLetter =>
  build({
    subject: "Код для удаления аккаунта GIPITI",
    code,
    paragraphs: [
      "Введите этот код, чтобы удалить аккаунт. Удаление нельзя отменить, весь остаток баланса сгорает и не возвращается.",
      "Код действует 30 минут. Если вы не удаляли аккаунт, никому не называйте код.",
    ],
  });

export const buildAccountDeletedLetter = (): AccountDeletionLetter =>
  build({
    subject: "Ваш аккаунт GIPITI удалён",
    paragraphs: [
      "Аккаунт и его данные удалены, вход по нему больше не работает. Записи о платежах мы храним, как того требует закон.",
      "Если вы не удаляли аккаунт, сразу напишите нам.",
    ],
  });
