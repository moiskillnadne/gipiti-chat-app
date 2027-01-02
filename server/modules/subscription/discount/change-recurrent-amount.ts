import { eq } from "drizzle-orm";
import { minorToMajorUnits } from "@/lib/billing/money";
import { buildReceipt } from "@/lib/payments/cloudpayments-widget";
import { db } from "@/server/db/connection";
import {
  subscription,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import {
  getSubscription,
  updateSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsReceipt } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { stopProviderCharges } from "@/server/modules/subscription/stop-provider-charges";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

const LOG_PREFIX = "[Subscription:Discount]";

export type ChangeAmountResult =
  /** The recurrent charges the asked amount. */
  | "applied"
  /** The provider said no to the update. */
  | "refused"
  /** No longer ours or no longer charging: nothing was changed, or it was stopped. */
  | "not_live"
  /** Nobody knows what the recurrent charges. */
  | "unknown";

export type ChangeRecurrentAmountInput = {
  userId: string;
  userSubscriptionId: string;
  /** The recurrent the caller means; another one on the row is left alone. */
  externalSubscriptionId: string;
  amountMinor: number;
};

/** Whether the row still wants this recurrent to charge. */
const isWanted = (
  row: UserSubscription | undefined,
  externalSubscriptionId: string
): row is UserSubscription =>
  row !== undefined &&
  row.status !== "cancelled" &&
  row.status !== "expired" &&
  !row.cancelAtPeriodEnd &&
  row.externalSubscriptionId === externalSubscriptionId;

const readRow = async (
  userSubscriptionId: string
): Promise<UserSubscription | undefined> => {
  const [row] = await db
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.id, userSubscriptionId))
    .limit(1);

  return row;
};

const readRowUnderLock = async (
  userId: string,
  userSubscriptionId: string
): Promise<UserSubscription | undefined> =>
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId }, tx);
    const [row] = await tx
      .select()
      .from(userSubscription)
      .where(eq(userSubscription.id, userSubscriptionId))
      .limit(1);

    return row;
  });

/** The receipt of one charge of `amount`, as the widget makes it for a purchase. */
const buildChargeReceipt = async (
  row: UserSubscription,
  amount: number
): Promise<CloudPaymentsReceipt | null> => {
  const [account, [plan]] = await Promise.all([
    getUserById(row.userId),
    db
      .select()
      .from(subscription)
      .where(eq(subscription.id, row.subscriptionId))
      .limit(1),
  ]);

  return account?.email && plan
    ? buildReceipt(plan.displayName ?? plan.code, amount, account.email)
    : null;
};

/**
 * What the recurrent charges now: its amount in major units while it is
 * active.
 */
const readRecurrent = async (
  externalSubscriptionId: string
): Promise<{ amount: number } | "not_live" | "unknown"> => {
  try {
    const current = await getSubscription(externalSubscriptionId);
    if (!current.Success) {
      return "unknown";
    }

    return current.Model.Status === "Active"
      ? { amount: current.Model.Amount }
      : "not_live";
  } catch (error) {
    console.error(`${LOG_PREFIX} recurrent not read`, {
      externalSubscriptionId,
      error,
    });
    return "unknown";
  }
};

const sendAmount = async (
  externalSubscriptionId: string,
  amount: number,
  customerReceipt: CloudPaymentsReceipt
): Promise<ChangeAmountResult> => {
  try {
    const response = await updateSubscription(externalSubscriptionId, {
      amount,
      customerReceipt,
    });
    if (!response.Success) {
      console.warn(`${LOG_PREFIX} update refused`, {
        externalSubscriptionId,
        amount,
        message: response.Message,
      });
      return "refused";
    }

    return response.Model?.Amount === amount ? "applied" : "unknown";
  } catch {
    // Logged and alerted by the client; it may have been applied.
    return "unknown";
  }
};

/** The update brought back a recurrent nobody of ours wants: stop it again. */
const stopRevivedRecurrent = async ({
  userId,
  externalSubscriptionId,
}: ChangeRecurrentAmountInput): Promise<void> => {
  const provider = await stopProviderCharges(externalSubscriptionId);
  console.error(`${LOG_PREFIX} recurrent changed while it was cancelled`, {
    userId,
    externalSubscriptionId,
    provider: provider.kind,
  });
  scheduleOpsAlert({
    key: "discount-revived-recurrent",
    dedupeId: externalSubscriptionId,
    title:
      provider.kind === "stopped"
        ? "Изменение суммы задело отменённое автосписание: мы отключили его снова"
        : "Отменённое автосписание могло включиться снова: отключите его",
    message:
      "Речь о деньгах: подписку отменили, пока менялась сумма. Проверьте в кабинете CloudPayments, что это автосписание отключено.",
    details: {
      userId,
      recurrentId: externalSubscriptionId,
      result: provider.kind,
    },
  });
};

/**
 * The only way the amount of a recurrent is changed. The provider brings back
 * a cancelled or ended recurrent on any `update`, so it is changed only while
 * both sides say it is alive, and checked again afterwards. Never call it
 * while `lockSubscriptionOfUser` is held.
 */
export const changeRecurrentAmount = async (
  input: ChangeRecurrentAmountInput
): Promise<ChangeAmountResult> => {
  const { userId, userSubscriptionId, externalSubscriptionId } = input;
  const row = await readRow(userSubscriptionId);

  if (!isWanted(row, externalSubscriptionId)) {
    return "not_live";
  }

  const amount = minorToMajorUnits(
    input.amountMinor,
    await getMinorUnits(row.currencyCode)
  );
  const recurrent = await readRecurrent(externalSubscriptionId);

  if (typeof recurrent === "string") {
    return recurrent;
  }
  if (recurrent.amount === amount) {
    return "applied";
  }

  const receipt = await buildChargeReceipt(row, amount);
  if (!receipt) {
    console.error(`${LOG_PREFIX} no data for the receipt`, {
      userId,
      userSubscriptionId,
    });
    return "unknown";
  }

  const result = await sendAmount(externalSubscriptionId, amount, receipt);

  // A cancel that came meanwhile may have been undone by the update.
  const after = await readRowUnderLock(userId, userSubscriptionId);
  if (!isWanted(after, externalSubscriptionId)) {
    await stopRevivedRecurrent(input);
    return "not_live";
  }

  return result;
};
