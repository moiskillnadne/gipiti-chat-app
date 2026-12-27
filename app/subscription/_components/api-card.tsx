import Link from "next/link";
import {
  API_KEYS_PATH,
  MANAGE_SUBSCRIPTION_PATH,
} from "@/app/account/api-keys/_lib/paths";
import { ChevronRightIcon, KeyIcon } from "@/components/api-docs/key-icons";
import styles from "@/components/billing/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import cardStyles from "./api-card.module.css";

type ApiCardProps = {
  /** Active keys of the account; null when they could not be counted. */
  activeKeyCount: number | null;
  /** This month's spend of all keys, already formatted; null when unknown. */
  spentThisMonthText: string | null;
  /** Set while the account has paid less than keys need; formatted texts. */
  purchaseProgress?: {
    paidText: string;
    requiredText: string;
    canTopUp: boolean;
  } | null;
};

/**
 * The way into the API keys page: a card on the balance page, shown only
 * while the feature is on for the visitor (the page decides that).
 *
 * The whole card is one tap target: the action link stretches over it. With
 * keys the action is obvious from the counts, so its text is for screen
 * readers only and the chevron carries it on screen.
 */
export async function ApiCard({
  activeKeyCount,
  spentThisMonthText,
  purchaseProgress = null,
}: ApiCardProps) {
  const t = await getTranslations("apiKeys.card");
  const hasKeys = activeKeyCount !== null && activeKeyCount > 0;
  const isPurchaseRequired = purchaseProgress !== null;

  const text = purchaseProgress
    ? t(
        purchaseProgress.canTopUp
          ? "purchaseText"
          : "purchaseTextSubscriptionOnly",
        {
          paid: purchaseProgress.paidText,
          required: purchaseProgress.requiredText,
        }
      )
    : t("text");
  const actionText = isPurchaseRequired
    ? t("subscribe")
    : hasKeys
      ? t("manage")
      : t("create");
  const isActionVisible = isPurchaseRequired || !hasKeys;

  return (
    <section
      aria-labelledby="api-card-title"
      className={`${styles.card} ${cardStyles.apiCard}`}
    >
      <span aria-hidden="true" className={cardStyles.apiIcon}>
        <KeyIcon />
      </span>
      <div className={cardStyles.apiBody}>
        <h3
          className={`${styles.cardTitle} ${cardStyles.apiCardTitle}`}
          id="api-card-title"
        >
          {t("title")}
          <span className={cardStyles.newTag}>{t("badge")}</span>
        </h3>
        <p className={cardStyles.apiCardText}>{text}</p>
        {hasKeys && !isPurchaseRequired && (
          <p className={cardStyles.apiMeta}>
            {spentThisMonthText
              ? t("activeKeysWithSpend", {
                  count: activeKeyCount,
                  amount: spentThisMonthText,
                })
              : t("activeKeys", { count: activeKeyCount })}
          </p>
        )}
        <Link
          className={`${cardStyles.apiAction} ${
            isActionVisible ? "" : cardStyles.apiActionTextHidden
          }`}
          href={isPurchaseRequired ? MANAGE_SUBSCRIPTION_PATH : API_KEYS_PATH}
        >
          {isActionVisible ? (
            actionText
          ) : (
            <span className="sr-only">{actionText}</span>
          )}
        </Link>
      </div>
      <ChevronRightIcon aria-hidden="true" className={cardStyles.apiChevron} />
    </section>
  );
}
