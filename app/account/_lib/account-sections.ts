import {
  KeyRound,
  LifeBuoy,
  type LucideIcon,
  ReceiptText,
  RefreshCw,
  UserRound,
} from "lucide-react";

import type { ApiCardData } from "@/app/subscription/_lib/load-api-card-data";
import type { SubscriptionDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDayMonth, pluralRu } from "@/lib/utils/format-billing";

/** What a row shows on its right. */
export type SectionValue = {
  text: string;
  /** A shorter wording for the narrow desktop column. */
  shortText?: string;
  tone?: "danger";
};

export type AccountSectionContext = {
  subscription: SubscriptionDto | null;
  /** Null when API keys are not on for this user. */
  apiKeys: ApiCardData | null;
  spendingText: string | null;
  /** Scoped to the `account` namespace. */
  t: TranslateFn;
};

type AccountSection = {
  id: "subscription" | "spending" | "apiKeys" | "security" | "help";
  /** The folder under `/account` whose row is highlighted; null for none. */
  segment: string | null;
  icon: LucideIcon;
  /** Rows of one group are drawn together. */
  group: number;
  href: (context: AccountSectionContext) => string;
  isAvailable: (context: AccountSectionContext) => boolean;
  value: (context: AccountSectionContext) => SectionValue | null;
};

/** A subscription in one of these states has something to manage. */
const MANAGEABLE_STATES: ReadonlySet<string> = new Set([
  "active",
  "cancelled",
  "past_due",
]);

const subscriptionValue = ({
  subscription,
  t,
}: AccountSectionContext): SectionValue => {
  const state = subscription?.state;

  if (state === "past_due") {
    return { text: t("values.pastDue"), tone: "danger" };
  }

  if (subscription && (state === "active" || state === "cancelled")) {
    const date = formatRuDayMonth(new Date(subscription.currentPeriodEnd));

    return state === "active"
      ? { text: t("values.renews", { date }), shortText: date }
      : { text: t("values.accessUntil", { date }) };
  }

  return { text: t("values.notConnected") };
};

const ACTIVE_KEY_FORMS = [
  "values.activeKeysOne",
  "values.activeKeysFew",
  "values.activeKeysMany",
] as const;

const apiKeysValue = ({
  apiKeys,
  t,
}: AccountSectionContext): SectionValue | null => {
  if (apiKeys?.unmetThresholdText) {
    const amount = apiKeys.unmetThresholdText;

    return { text: t("values.apiAfterPayments", { amount }) };
  }

  const count = apiKeys?.activeKeyCount;
  if (count === null || count === undefined) {
    return null;
  }

  if (count === 0) {
    return { text: t("values.noKeys") };
  }

  return { text: t(pluralRu(count, ACTIVE_KEY_FORMS), { count }) };
};

/**
 * The sections of the account. A new section is added here and nowhere else.
 * Until the pages under `/account` exist, `href` leads to today's pages.
 * «Память» has no page yet, so it has no row.
 */
const ACCOUNT_SECTIONS: readonly AccountSection[] = [
  {
    id: "subscription",
    segment: "subscription",
    icon: RefreshCw,
    group: 1,
    href: ({ subscription }) =>
      subscription && MANAGEABLE_STATES.has(subscription.state)
        ? "/subscription/manage"
        : "/manage-subscription",
    isAvailable: () => true,
    value: subscriptionValue,
  },
  {
    id: "spending",
    segment: "spending",
    icon: ReceiptText,
    group: 1,
    href: () => "/subscription/usage",
    isAvailable: () => true,
    value: ({ spendingText }) =>
      spendingText === null ? null : { text: spendingText },
  },
  {
    id: "apiKeys",
    segment: "api-keys",
    icon: KeyRound,
    group: 2,
    href: () => "/api-keys",
    isAvailable: ({ apiKeys }) => apiKeys !== null,
    value: apiKeysValue,
  },
  {
    id: "security",
    segment: "security",
    icon: UserRound,
    group: 3,
    href: () => "/account/security",
    isAvailable: () => true,
    value: () => null,
  },
  {
    id: "help",
    segment: null,
    icon: LifeBuoy,
    group: 3,
    href: () => "/legal/support",
    isAvailable: () => true,
    value: () => null,
  },
];

export type AccountSectionRow = {
  id: AccountSection["id"];
  segment: string | null;
  icon: LucideIcon;
  label: string;
  href: string;
  value: SectionValue | null;
};

/** The rows this user sees, split into their groups. */
export const buildAccountSectionGroups = (
  context: AccountSectionContext
): AccountSectionRow[][] => {
  const available = ACCOUNT_SECTIONS.filter((section) =>
    section.isAvailable(context)
  );
  const groupNumbers = [...new Set(available.map(({ group }) => group))];

  return groupNumbers.map((groupNumber) =>
    available
      .filter(({ group }) => group === groupNumber)
      .map(({ id, segment, icon, href, value }) => ({
        id,
        segment,
        icon,
        label: context.t(`sections.${id}`),
        href: href(context),
        value: value(context),
      }))
  );
};
