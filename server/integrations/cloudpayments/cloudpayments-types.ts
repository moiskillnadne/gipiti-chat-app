export type CloudPaymentsInterval = "Day" | "Week" | "Month";

export type CloudPaymentsSubscriptionStatus =
  | "Active"
  | "PastDue"
  | "Cancelled"
  | "Rejected"
  | "Expired";

export type CloudPaymentsConfig = {
  publicId: string;
  apiSecret: string;
};

export type CloudPaymentsRecurrentParams = {
  interval: CloudPaymentsInterval;
  period: number;
  amount?: number;
  startDate?: string;
  maxPeriods?: number;
  customerReceipt?: CloudPaymentsReceipt;
};

export type CloudPaymentsReceipt = {
  Items: CloudPaymentsReceiptItem[];
  taxationSystem?: number;
  email?: string;
  phone?: string;
  isBso?: boolean;
  amounts?: {
    electronic: number;
    advancePayment?: number;
    credit?: number;
    provision?: number;
  };
};

export type CloudPaymentsReceiptItem = {
  label: string;
  price: number;
  quantity: number;
  amount: number;
  vat: number;
  method?: number;
  object?: number;
};

export type CloudPaymentsPaymentOptions = {
  publicId: string;
  description: string;
  amount: number;
  currency: string;
  accountId: string;
  invoiceId?: string;
  email?: string;
  skin?: "mini" | "modern" | "classic";
  autoClose?: number;
  data?: {
    CloudPayments?: {
      CustomerReceipt?: CloudPaymentsReceipt;
      recurrent?: CloudPaymentsRecurrentParams;
    };
    [key: string]: unknown;
  };
  jsonData?: {
    [key: string]: unknown;
  };
};

export type CloudPaymentsWidgetResult = {
  success: boolean;
  transactionId?: number;
  reason?: string;
};

export type CloudPaymentsSubscription = {
  Id: string;
  AccountId: string;
  Description: string | null;
  Email: string | null;
  Amount: number;
  CurrencyCode: number;
  Currency: string;
  RequireConfirmation: boolean;
  StartDate: string;
  StartDateIso: string;
  IntervalCode: number;
  Interval: CloudPaymentsInterval;
  Period: number;
  MaxPeriods: number | null;
  CultureName: string;
  StatusCode: number;
  Status: CloudPaymentsSubscriptionStatus;
  SuccessfulTransactionsNumber: number;
  FailedTransactionsNumber: number;
  LastTransactionDate: string | null;
  LastTransactionDateIso: string | null;
  NextTransactionDate: string | null;
  NextTransactionDateIso: string | null;
  Receipt: CloudPaymentsReceipt | null;
  FailoverSchemeId: string | null;
};

export type CloudPaymentsApiResponse<T> = {
  Model: T;
  Success: boolean;
  Message: string | null;
};

export type CloudPaymentsWebhookPayload = {
  TransactionId: number;
  Amount: number;
  Currency: string;
  DateTime: string;
  CardFirstSix: string;
  CardLastFour: string;
  CardType: string;
  CardExpDate: string;
  TestMode: boolean;
  Status: string;
  OperationType: string;
  InvoiceId?: string;
  AccountId?: string;
  SubscriptionId?: string;
  Token?: string;
  /** `"TinkoffPay"` (T-Pay, seen in production), `"Sbp"` (per the docs); absent for a plain card payment in older notifications. */
  PaymentMethod?: string;
  Name?: string;
  Email?: string;
  IpAddress?: string;
  IpCountry?: string;
  IpCity?: string;
  IpRegion?: string;
  IpLatitude?: string;
  IpLongitude?: string;
  Description?: string;
  Data?: string;
  Reason?: string;
  ReasonCode?: number;
};

export type CloudPaymentsCheckWebhook = CloudPaymentsWebhookPayload;
export type CloudPaymentsPayWebhook = CloudPaymentsWebhookPayload;
export type CloudPaymentsFailWebhook = CloudPaymentsWebhookPayload;
export type CloudPaymentsRecurrentWebhook = CloudPaymentsWebhookPayload & {
  Id: string;
  /** 0 in the notification sent when a recurrent is only created. */
  SuccessfulTransactionsNumber?: number;
  FailedTransactionsNumber: number;
  /** `yyyy-MM-dd HH:mm:ss` in UTC: the last successful charge. */
  LastTransactionDate?: string;
  StatusCode: number;
  Status: "Active" | "Cancelled" | "PastDue" | "Rejected" | "Expired";
};
export type CloudPaymentsCancelWebhook = {
  Id?: string; // Subscription ID (only present for subscription cancellations)
  AccountId?: string; // User ID
  TransactionId?: number; // Present for transaction cancellations (voided payments)
  Amount?: number;
  OperationType?: string;
  Email?: string;
  DateTime?: string;
  Data?: string;
};

// Refund notification: sent when a payment is refunded (fully or partially)
// from the back office or via the API. `TransactionId` is the refund itself;
// `PaymentTransactionId` is the original payment.
export type CloudPaymentsRefundWebhook = {
  TransactionId?: number | string;
  PaymentTransactionId?: number | string;
  Amount?: number | string;
  DateTime?: string;
  OperationType?: string;
  InvoiceId?: string;
  AccountId?: string;
  Email?: string;
  Data?: string;
};

export type CloudPaymentsWebhookResponse = {
  code: number;
};

export type CloudPaymentsWidgetOptions = {
  language?: string;
  email?: string;
  applePaySupport?: boolean;
  googlePaySupport?: boolean;
  yandexPaySupport?: boolean;
  masterPassSupport?: boolean;
  tinkoffInstallmentSupport?: boolean;
  loanSupport?: boolean;
  tinkoffPaySupport?: boolean;
  dolyameSupport?: boolean;
  mirPaySupport?: boolean;
  speiSupport?: boolean;
  cashSupport?: boolean;
  cardInstallmentSupport?: boolean;
  foreignSupport?: boolean;
  sbpSupport?: boolean;
  sberPaySupport?: boolean;
};

declare global {
  // biome-ignore lint/nursery/useConsistentTypeDefinitions: <We have to extend the window object>
  interface Window {
    cp: {
      CloudPayments: new (
        options?: CloudPaymentsWidgetOptions
      ) => CloudPaymentsWidget;
    };
  }
}

export type CloudPaymentsWidget = {
  pay: (
    scheme: "auth" | "charge",
    options: CloudPaymentsPaymentOptions,
    callbacks: {
      onSuccess?: (options: CloudPaymentsPaymentOptions) => void;
      onFail?: (reason: string, options: CloudPaymentsPaymentOptions) => void;
      onComplete?: (
        paymentResult: CloudPaymentsWidgetResult,
        options: CloudPaymentsPaymentOptions
      ) => void;
    }
  ) => void;
  charge: (
    options: CloudPaymentsPaymentOptions,
    onSuccess?: (options: CloudPaymentsPaymentOptions) => void,
    onFail?: (reason: string, options: CloudPaymentsPaymentOptions) => void
  ) => void;
  auth: (
    options: CloudPaymentsPaymentOptions,
    onSuccess?: (options: CloudPaymentsPaymentOptions) => void,
    onFail?: (reason: string, options: CloudPaymentsPaymentOptions) => void
  ) => void;
};

export type CreateSubscriptionParams = {
  token: string;
  accountId: string;
  description: string;
  email: string;
  amount: number;
  currency: string;
  requireConfirmation: boolean;
  startDate: string;
  interval: CloudPaymentsInterval;
  period: number;
  maxPeriods?: number;
  customerReceipt?: CloudPaymentsReceipt;
  /** Sent as `X-Request-ID`: a repeat within an hour creates nothing new. */
  requestId?: string;
};
