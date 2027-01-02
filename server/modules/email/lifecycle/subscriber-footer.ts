import { formatRuDayMonth } from "@/lib/utils/format-billing";
import type { EmailKind } from "@/server/db/schema";
import type { EmailBlock } from "../layout/block";
import { footer } from "../layout/footer";
import { buildSiteUrl } from "./links";
import type { SubscriberLetterContext } from "./types";

/** The footer of letters 2 to 5. */
export const subscriberFooter = (
  { appUrl, unsubscribeUrl, consentDate }: SubscriberLetterContext,
  kind: EmailKind
): EmailBlock =>
  footer([
    `Вы получили это письмо, потому что включили советы GIPITI ${formatRuDayMonth(consentDate)}.`,
    {
      links: [
        { label: "Отписаться", href: unsubscribeUrl },
        {
          label: "Настройки писем",
          href: buildSiteUrl({ appUrl, path: "/account/security", kind }),
        },
      ],
    },
  ]);
