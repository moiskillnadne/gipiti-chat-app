import type { TransactionDto } from "@/client/shared/api/types";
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
]);

/** The descriptions the server writes for itself; the type says the same. */
const INTERNAL_DESCRIPTIONS: ReadonlySet<string> = new Set([
  "One-time balance top-up",
  "Email verification bonus",
  "Welcome grant",
  "Onboarding quiz bonus",
  "API debt repaid from the subscription pool",
  "CloudPayments refund",
]);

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
  /** The human name of a model id. */
  resolveModelName: (modelId: string) => string;
};

type Wording = { title: string; details: (string | null)[] };

const describeDebit = (
  transaction: TransactionDto,
  { isApiFilter, t, resolveModelName }: OperationContext
): Wording => {
  const { modelId, description, apiKeyName, chatTitle } = transaction;
  const toolKind = modelId ? KIND_BY_TOOL_MODEL[modelId] : undefined;
  const kind = toolKind ?? KIND_BY_DESCRIPTION[description ?? ""];
  const kindLabel = kind ? t(`kinds.${kind}`) : null;
  const model = modelId && !toolKind ? resolveModelName(modelId) : null;
  let subject: string | null = chatTitle;

  if (apiKeyName) {
    subject = t("apiKey", { name: apiKeyName });
  } else if (isApiFilter) {
    subject = t("api");
  }

  return {
    title: subject ?? kindLabel ?? t("types.usage_debit"),
    details: [subject ? kindLabel : null, model],
  };
};

const describeOther = (
  { type, description }: TransactionDto,
  { t }: OperationContext
): Wording => ({
  title: t(`types.${KNOWN_TYPES.has(type) ? type : "other"}`),
  // What a person wrote (a plan's name, support's note) is not in the type.
  details: [
    description && !INTERNAL_DESCRIPTIONS.has(description) ? description : null,
  ],
});

export const toOperationRow = (
  transaction: TransactionDto,
  context: OperationContext
): MoneyRowData => {
  const { amountMinor, currencyCode } = transaction.amount;
  const { title, details } =
    transaction.type === "usage_debit"
      ? describeDebit(transaction, context)
      : describeOther(transaction, context);
  const amount = formatExactMoney(
    amountMinor,
    currencyCode,
    context.minorUnits
  );
  const isCredit = amountMinor > 0;

  return {
    key: transaction.id,
    title,
    details: [...details, TIME.format(new Date(transaction.createdAt))]
      .filter(Boolean)
      .join(", "),
    amountText: isCredit ? `+${amount}` : amount,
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
