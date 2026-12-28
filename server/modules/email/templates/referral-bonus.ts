import { emailConfig } from "@/server/integrations/resend/client";

type ReferralBonusEmailProps = {
  /** The bonus as it is shown, for example `150 ₽`. */
  amount: string;
  /** `<app url>/account`. */
  accountUrl: string;
};

const content = {
  body: "Друг, которого вы пригласили, оплатил GIPITI. Мы зачислили ваш бонус. Он не сгорает, тратить можно на любые модели.",
  buttonText: "Открыть кабинет",
  supportText: "Есть вопросы? Свяжитесь с нашей службой поддержки.",
};

export const getReferralBonusEmailSubject = (amount: string): string =>
  `${amount} за приглашение друга`;

const getHeading = (amount: string): string => `${amount} уже на балансе`;

export const getReferralBonusEmailHtml = ({
  amount,
  accountUrl,
}: ReferralBonusEmailProps): string =>
  `
<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${getReferralBonusEmailSubject(amount)}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f6f6f6;">
  <table role="presentation" style="width: 100%; border-collapse: collapse;">
    <tr>
      <td align="center" style="padding: 40px 0;">
        <table role="presentation" style="width: 600px; max-width: 100%; border-collapse: collapse; background-color: #ffffff; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
          <tr>
            <td style="padding: 40px 40px 20px 40px; text-align: center;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 600; color: #1a1a1a;">
                ${getHeading(amount)}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 40px 40px 40px; text-align: center;">
              <p style="margin: 0 0 24px 0; font-size: 16px; line-height: 24px; color: #4a4a4a;">
                ${content.body}
              </p>
              <a href="${accountUrl}" style="display: inline-block; padding: 12px 24px; background-color: #1a1a1a; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 14px; font-weight: 500;">
                ${content.buttonText}
              </a>
            </td>
          </tr>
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

export const getReferralBonusEmailText = ({
  amount,
  accountUrl,
}: ReferralBonusEmailProps): string =>
  `
${getHeading(amount)}

${content.body}

${content.buttonText}: ${accountUrl}

${content.supportText}
${emailConfig.supportEmail}
  `.trim();
