import {
  Brain,
  KeyRound,
  LifeBuoy,
  type LucideIcon,
  Plug,
  ReceiptText,
  RefreshCw,
  Smartphone,
  UserPlus,
  UserRound,
} from "lucide-react";

import type { ApiCardData } from "@/app/account/_lib/load-api-card-data";
import type {
  IntegrationListDto,
  MemoryListDto,
  SubscriptionDto,
} from "@/client/shared/api/types";
import { REFERRAL_BONUS_PERCENT } from "@/lib/billing/constants";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDayMonth, pluralRu } from "@/lib/utils/format-billing";

/** What a row shows on its right. */
export type SectionValue = {
  text: string;
  /** A shorter wording for the narrow desktop column. */
  shortText?: string;
  tone?: "danger";
};

export type MemoryRowData = {
  /** Null when the list could not be read. */
  memories: MemoryListDto | null;
};

export type IntegrationsRowData = {
  /** Null when the list could not be read. */
  integrations: IntegrationListDto | null;
};

export type AccountSectionContext = {
  subscription: SubscriptionDto | null;
  /** Null when API keys are not on for this user. */
  apiKeys: ApiCardData | null;
  spending: SectionValue | null;
  memory: MemoryRowData;
  /** Null when integrations are not on for this user. */
  integrations: IntegrationsRowData | null;
  /** The invite program is on for this user. */
  isInviteEnabled: boolean;
  /** This user may open `/app`, and there is a release. */
  isAppPageOffered: boolean;
  now: Date;
  /** Scoped to the `account` namespace. */
  t: TranslateFn;
};

type AccountSection = {
  id:
    | "subscription"
    | "spending"
    | "invite"
    | "memory"
    | "integrations"
    | "apiKeys"
    | "security"
    | "app"
    | "help";
  /** The folder under `/account` whose row is highlighted; null for none. */
  segment: string | null;
  icon: LucideIcon;
  /** Rows of one group are drawn together. */
  group: number;
  href: (context: AccountSectionContext) => string;
  isAvailable: (context: AccountSectionContext) => boolean;
  value: (context: AccountSectionContext) => SectionValue | null;
};

const subscriptionValue = ({
  subscription,
  now,
  t,
}: AccountSectionContext): SectionValue => {
  const state = subscription?.state;

  if (state === "past_due") {
    return { text: t("values.pastDue"), tone: "danger" };
  }

  if (subscription && (state === "active" || state === "cancelled")) {
    const periodEnd = new Date(subscription.currentPeriodEnd);
    // The renewal has not arrived: no date in the past is announced.
    if (state === "active" && periodEnd.getTime() <= now.getTime()) {
      return { text: t("values.awaitingRenewal") };
    }

    const date = formatRuDayMonth(periodEnd);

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

const FACT_FORMS = [
  "values.factsOne",
  "values.factsFew",
  "values.factsMany",
] as const;

/** The facts of the account memory and of the projects' memories together. */
const memoryValue = ({
  memory,
  t,
}: AccountSectionContext): SectionValue | null => {
  const { memories } = memory;
  if (!memories) {
    return null;
  }

  const count = [memories.account, ...memories.projects].reduce(
    (total, { factCount }) => total + factCount,
    0
  );

  if (count > 0) {
    return { text: t(pluralRu(count, FACT_FORMS), { count }) };
  }

  return {
    text: t(
      memories.account.isEnabled ? "values.memoryEmpty" : "values.memoryOff"
    ),
  };
};

const CONNECTED_FORMS = [
  "values.integrationsOne",
  "values.integrationsFew",
  "values.integrationsMany",
] as const;

/** A service that lost its access comes before how many still work. */
const integrationsValue = ({
  integrations,
  t,
}: AccountSectionContext): SectionValue | null => {
  const list = integrations?.integrations;
  if (!list) {
    return null;
  }

  if (list.items.some(({ status }) => status === "needs_reauth")) {
    return { text: t("values.integrationsReauth"), tone: "danger" };
  }

  const count = list.items.filter(
    ({ status }) => status !== "not_connected"
  ).length;
  if (count > 0) {
    return { text: t(pluralRu(count, CONNECTED_FORMS), { count }) };
  }

  return {
    text: t(
      list.access.state === "purchase_required"
        ? "values.integrationsAfterPayment"
        : "values.integrationsNone"
    ),
  };
};

/**
 * The sections of the account. A new section is added here and nowhere else.
 */
const ACCOUNT_SECTIONS: readonly AccountSection[] = [
  {
    id: "subscription",
    segment: "subscription",
    icon: RefreshCw,
    group: 1,
    href: () => "/account/subscription",
    isAvailable: () => true,
    value: subscriptionValue,
  },
  {
    id: "spending",
    segment: "spending",
    icon: ReceiptText,
    group: 1,
    href: () => "/account/spending",
    isAvailable: () => true,
    value: ({ spending }) => spending,
  },
  {
    id: "invite",
    segment: "invite",
    icon: UserPlus,
    group: 1,
    href: () => "/account/invite",
    isAvailable: ({ isInviteEnabled }) => isInviteEnabled,
    value: ({ t }) => ({
      text: t("values.invite", { percent: REFERRAL_BONUS_PERCENT }),
    }),
  },
  {
    id: "memory",
    segment: "memory",
    icon: Brain,
    group: 2,
    href: () => "/account/memory",
    isAvailable: () => true,
    value: memoryValue,
  },
  {
    id: "integrations",
    segment: "integrations",
    icon: Plug,
    group: 2,
    href: () => "/account/integrations",
    isAvailable: ({ integrations }) => integrations !== null,
    value: integrationsValue,
  },
  {
    id: "apiKeys",
    segment: "api-keys",
    icon: KeyRound,
    group: 2,
    href: () => "/account/api-keys",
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
    id: "app",
    segment: null,
    icon: Smartphone,
    group: 3,
    href: () => "/app",
    isAvailable: ({ isAppPageOffered }) => isAppPageOffered,
    value: ({ t }) => ({ text: t("values.appAndroid") }),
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
