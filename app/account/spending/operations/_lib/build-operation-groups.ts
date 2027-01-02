import { formatPlanPrice } from "@/app/account/subscription/_lib/plan-price";
import type { MoneyDto, TransactionDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatExactMoney } from "../../../_lib/format-exact-money";
import type { DayGroup, MoneyRowData } from "../../_lib/build-day-groups";
import { formatDayLabel } from "../../_lib/day-label";
import { toMoscowDay } from "../../_lib/month";

const KNOWN_TYPES: ReadonlySet<string> = new Set([
  "welcome",
  "email_bonus",
  "quiz_bonus",
  "subscription_renewal",
  "subscription_purchase",
  "topup_purchase",
  "usage_debit",
  "refund",
  "adjustment",
  "debt_repayment",
  "referral_friend_bonus",
  "referral_bonus",
]);

/** The descriptions the server and its scripts write for themselves. */
const INTERNAL_DESCRIPTION =
  /^(One-time balance top-up|Email verification bonus|Welcome grant|Onboarding quiz bonus|API debt repaid from the subscription pool|Referral friend bonus|Referral bonus|CloudPayments refund|Manual balance credit|Free plan assignment)/;

const KIND_BY_DESCRIPTION: Record<string, string> = {
  "Chat completion": "text",
  "Chat completion (stopped)": "stopped",
  "Chat completion (stalled)": "interrupted",
  "Chat completion (error)": "interrupted",
  "Image generation": "image",
  "Video generation": "video",
};

/** Web search and page reading are told apart by a model id of their own. */
const KIND_BY_TOOL_MODEL: Record<string, string> = {
  "web-search": "search",
  "page-read": "extract",
  // Written before the gateway replaced Tavily; still in the history.
  "tavily-search": "search",
  "tavily-extract": "extract",
};

const TIME = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Europe/Moscow",
});

export type OperationContext = {
  isApiFilter: boolean;
  minorUnits: number;
  now: Date;
  /** Scoped to `account.operations`. */
  t: TranslateFn;
  /** Scoped to `account.spending`. */
  tDays: TranslateFn;
};

type Wording = {
  title: string;
  details: (string | null)[];
  /** What the row's figure says; zero shows none. */
  shownMinor: number;
};

const describeDebit = (
  transaction: TransactionDto,
  { isApiFilter, t }: OperationContext
): Wording => {
  const { modelId, modelName, description, apiKeyName, chatTitle } =
    transaction;
  const toolKind = modelId ? KIND_BY_TOOL_MODEL[modelId] : undefined;
  const kind = toolKind ?? KIND_BY_DESCRIPTION[description ?? ""];
  const kindLabel = kind ? t(`kinds.${kind}`) : null;
  const model = toolKind ? null : modelName;
  let subject: string | null = chatTitle;

  if (apiKeyName) {
    subject = t("apiKey", { name: apiKeyName });
  } else if (isApiFilter) {
    subject = t("api");
  }

  return {
    title: subject ?? kindLabel ?? t("types.usage_debit"),
    details: [subject ? kindLabel : null, model],
    shownMinor: transaction.amount.amountMinor,
  };
};

const formatAmount = (
  { amountMinor, currencyCode }: MoneyDto,
  { minorUnits }: OperationContext
): string => formatExactMoney(amountMinor, currencyCode, minorUnits);

/**
 * The end of a subscription and a renewal are both stored as a renewal. The
 * end shows what burned; a renewal or purchase shows what came to the pool,
 * which is the change of the balance plus what burned to make room.
 */
const describePoolReset = (
  transaction: TransactionDto,
  context: OperationContext
): Wording => {
  const { t } = context;
  const { type, amount, burnedAmount, isSubscriptionEnd } = transaction;

  if (isSubscriptionEnd) {
    return {
      title: t("types.subscription_end"),
      details: [burnedAmount ? t("burnedAll") : null],
      shownMinor: amount.amountMinor,
    };
  }

  const creditedMinor = amount.amountMinor + (burnedAmount?.amountMinor ?? 0);
  const { chargedAmount } = transaction;
  // A discounted charge puts more on the balance than the card paid.
  const discounted =
    chargedAmount && chargedAmount.amountMinor < creditedMinor
      ? t("discounted", {
          charged: formatPlanPrice(chargedAmount, context.minorUnits),
          credited: formatPlanPrice(
            { ...amount, amountMinor: creditedMinor },
            context.minorUnits
          ),
        })
      : null;

  return {
    title: t(`types.${type}`),
    details: [
      discounted,
      burnedAmount
        ? t("burned", { amount: formatAmount(burnedAmount, context) })
        : null,
    ],
    shownMinor: creditedMinor,
  };
};

const describeOther = (
  transaction: TransactionDto,
  context: OperationContext
): Wording => {
  const { t } = context;
  const { type, amount, description, refundedAmount, repaidAmount } =
    transaction;

  if (type === "subscription_renewal" || type === "subscription_purchase") {
    return describePoolReset(transaction, context);
  }

  // A negative friend bonus is the bonus taken back after a refund.
  const isBonusCancelled =
    type === "referral_friend_bonus" && amount.amountMinor < 0;
  const knownType = KNOWN_TYPES.has(type) ? type : "other";
  const title = t(
    `types.${isBonusCancelled ? "referral_friend_bonus_cancelled" : knownType}`
  );
  const shownMinor = amount.amountMinor;

  if (type === "referral_friend_bonus" && !isBonusCancelled) {
    // No percent: a capped bonus is less than the share.
    return { title, details: [t("firstPayment")], shownMinor };
  }
  if (refundedAmount) {
    const toCard = formatAmount(refundedAmount, context);

    return { title, details: [t("toCard", { amount: toCard })], shownMinor };
  }
  if (repaidAmount) {
    const repaid = formatAmount(repaidAmount, context);

    return { title, details: [t("repaid", { amount: repaid })], shownMinor };
  }

  return {
    title,
    // What a person wrote (support's note) is not in the type.
    details: [
      description && !INTERNAL_DESCRIPTION.test(description)
        ? description
        : null,
    ],
    shownMinor,
  };
};

export const toOperationRow = (
  transaction: TransactionDto,
  context: OperationContext
): MoneyRowData => {
  const { title, details, shownMinor } =
    transaction.type === "usage_debit"
      ? describeDebit(transaction, context)
      : describeOther(transaction, context);
  const amount = formatAmount(
    { ...transaction.amount, amountMinor: shownMinor },
    context
  );
  const isCredit = shownMinor > 0;
  const amountText = isCredit ? `+${amount}` : amount;

  return {
    key: transaction.id,
    title,
    details: [...details, TIME.format(new Date(transaction.createdAt))]
      .filter(Boolean)
      .join(", "),
    amountText: shownMinor === 0 ? "" : amountText,
    isCredit,
  };
};

/** The rows under their Moscow days; they arrive newest first. */
export const buildOperationGroups = (
  transactions: TransactionDto[],
  context: OperationContext
): DayGroup[] => {
  const groups: DayGroup[] = [];

  for (const transaction of transactions) {
    const day = toMoscowDay(new Date(transaction.createdAt));
    let group = groups.at(-1);

    if (group?.key !== day) {
      group = {
        key: day,
        label: formatDayLabel(day, context.now, {
          today: context.tDays("today"),
          yesterday: context.tDays("yesterday"),
        }),
        rows: [],
      };
      groups.push(group);
    }
    group.rows.push(toOperationRow(transaction, context));
  }

  return groups;
};
