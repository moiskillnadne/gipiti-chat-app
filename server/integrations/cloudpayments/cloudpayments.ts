import { fetchWithDeadline } from "@/server/http/fetch-with-deadline";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

import {
  CLOUDPAYMENTS_API_URL,
  getCloudPaymentsConfig,
} from "./cloudpayments-config";
import type {
  CloudPaymentsApiResponse,
  CloudPaymentsReceipt,
  CloudPaymentsSubscription,
  CreateSubscriptionParams,
} from "./cloudpayments-types";

/**
 * The provider answers in a second or two. Short enough that two calls in a
 * row fit inside the webhook route's `maxDuration` (25 s).
 */
export const CLOUDPAYMENTS_TIMEOUT_MS = 10_000;

function getAuthHeader(): string {
  const config = getCloudPaymentsConfig();
  const credentials = Buffer.from(
    `${config.publicId}:${config.apiSecret}`
  ).toString("base64");
  return `Basic ${credentials}`;
}

async function cloudPaymentsRequest<T>(
  endpoint: string,
  body: Record<string, unknown>,
  requestId?: string
): Promise<CloudPaymentsApiResponse<T>> {
  return await fetchWithDeadline({
    url: `${CLOUDPAYMENTS_API_URL}${endpoint}`,
    operation: `CloudPayments ${endpoint}`,
    timeoutMs: CLOUDPAYMENTS_TIMEOUT_MS,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: getAuthHeader(),
        // Idempotency: the provider keeps the answer of an id for an hour.
        ...(requestId ? { "X-Request-ID": requestId } : {}),
      },
      body: JSON.stringify(body),
    },
    read: async (response) => {
      if (!response.ok) {
        throw new Error(`CloudPayments API error: ${response.status}`);
      }

      return await response.json();
    },
  });
}

/**
 * A call that changes something at the provider. When it fails without an
 * answer (a time limit, a lost connection), nobody knows whether the change
 * was applied: it is logged as unknown and thrown, never read as success.
 */
async function cloudPaymentsWrite<T>(
  endpoint: string,
  body: Record<string, unknown>,
  requestId?: string
): Promise<CloudPaymentsApiResponse<T>> {
  try {
    return await cloudPaymentsRequest<T>(endpoint, body, requestId);
  } catch (error) {
    console.error("[CloudPayments] write outcome unknown", {
      operation: endpoint,
      subscriptionId: body.Id,
      accountId: body.AccountId,
      error,
    });
    scheduleOpsAlert({
      key: "cloudpayments-write-unknown",
      dedupeId: `${endpoint}:${body.Id ?? body.AccountId ?? ""}`,
      title: "CloudPayments не ответил на изменение подписки",
      message:
        "Неизвестно, применилось ли изменение: от этого зависят будущие списания с карты. Найдите подписку в кабинете CloudPayments и сверьте её состояние с нашим.",
      details: {
        operation: endpoint,
        recurrentId: typeof body.Id === "string" ? body.Id : undefined,
        userId: typeof body.AccountId === "string" ? body.AccountId : undefined,
      },
    });
    throw error;
  }
}

export async function createSubscription(
  params: CreateSubscriptionParams
): Promise<CloudPaymentsApiResponse<CloudPaymentsSubscription>> {
  return await cloudPaymentsWrite<CloudPaymentsSubscription>(
    "/subscriptions/create",
    {
      Token: params.token,
      AccountId: params.accountId,
      Description: params.description,
      Email: params.email,
      Amount: params.amount,
      Currency: params.currency,
      RequireConfirmation: params.requireConfirmation,
      StartDate: params.startDate,
      Interval: params.interval,
      Period: params.period,
      MaxPeriods: params.maxPeriods,
      CustomerReceipt: params.customerReceipt,
    },
    params.requestId
  );
}

export async function getSubscription(
  subscriptionId: string
): Promise<CloudPaymentsApiResponse<CloudPaymentsSubscription>> {
  return await cloudPaymentsRequest<CloudPaymentsSubscription>(
    "/subscriptions/get",
    {
      Id: subscriptionId,
    }
  );
}

export async function findSubscriptions(
  accountId: string
): Promise<CloudPaymentsApiResponse<CloudPaymentsSubscription[]>> {
  return await cloudPaymentsRequest<CloudPaymentsSubscription[]>(
    "/subscriptions/find",
    { accountId }
  );
}

export async function updateSubscription(
  subscriptionId: string,
  updates: {
    description?: string;
    amount?: number;
    currency?: string;
    requireConfirmation?: boolean;
    startDate?: string;
    interval?: string;
    period?: number;
    maxPeriods?: number;
    /** The receipt of each later charge. */
    customerReceipt?: CloudPaymentsReceipt;
  }
): Promise<CloudPaymentsApiResponse<CloudPaymentsSubscription>> {
  return await cloudPaymentsWrite<CloudPaymentsSubscription>(
    "/subscriptions/update",
    {
      Id: subscriptionId,
      Description: updates.description,
      Amount: updates.amount,
      Currency: updates.currency,
      RequireConfirmation: updates.requireConfirmation,
      StartDate: updates.startDate,
      Interval: updates.interval,
      Period: updates.period,
      MaxPeriods: updates.maxPeriods,
      CustomerReceipt: updates.customerReceipt,
    }
  );
}

export async function cancelSubscription(
  subscriptionId: string
): Promise<CloudPaymentsApiResponse<null>> {
  return await cloudPaymentsWrite<null>("/subscriptions/cancel", {
    Id: subscriptionId,
  });
}

export async function chargeByToken(params: {
  amount: number;
  currency: string;
  accountId: string;
  token: string;
  description: string;
  invoiceId?: string;
  email?: string;
}): Promise<
  CloudPaymentsApiResponse<{
    TransactionId: number;
    Amount: number;
    Currency: string;
    Status: string;
  }>
> {
  return await cloudPaymentsWrite("/payments/tokens/charge", {
    Amount: params.amount,
    Currency: params.currency,
    AccountId: params.accountId,
    Token: params.token,
    Description: params.description,
    InvoiceId: params.invoiceId,
    Email: params.email,
  });
}

export async function voidPayment(params: {
  transactionId: number;
}): Promise<CloudPaymentsApiResponse<null>> {
  return await cloudPaymentsWrite<null>("/payments/void", {
    TransactionId: params.transactionId,
  });
}
