import { codeCard } from "../layout/figures";
import { footer } from "../layout/footer";
import { type RenderedEmail, renderEmail } from "../layout/render-email";
import { heading, paragraph } from "../layout/text-blocks";

type EmailVerificationProps = {
  code: string;
  /** The site's address, for the logo. */
  appUrl: string;
};

const SUPPORT_EMAIL = "support@gipiti.ru";

/**
 * The code letter. The code must appear neither in the subject nor in the
 * preheader: both are shown on a locked screen.
 */
export const getEmailVerificationEmail = ({
  code,
  appUrl,
}: EmailVerificationProps): RenderedEmail =>
  renderEmail({
    subject: "Код для подтверждения почты в GIPITI",
    preheader: "Действует 30 минут. Никому его не называйте",
    appUrl,
    blocks: [
      heading("Подтвердите почту"),
      paragraph("Введите этот код на странице подтверждения."),
      codeCard(code, "действует 30 минут"),
      paragraph(
        "Никому не называйте код, даже если просят от имени GIPITI. Если вы не создавали аккаунт, ничего делать не нужно."
      ),
    ],
    footer: footer([
      "Служебное письмо: без кода не подтвердить почту, поэтому отключить его нельзя.",
      {
        lead: "Нужна помощь?",
        links: [{ label: SUPPORT_EMAIL, href: `mailto:${SUPPORT_EMAIL}` }],
      },
    ]),
  });
