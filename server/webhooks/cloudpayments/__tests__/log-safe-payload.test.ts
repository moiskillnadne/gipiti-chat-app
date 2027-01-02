import { describe, expect, it } from "vitest";

import {
  toLogSafeData,
  toLogSafePayload,
  toLogSafePresence,
} from "../log-safe-payload";

const PAYER_EMAIL = "payer@example.com";
const CARD_TOKEN = "tk_0123456789abcdef0123456789abcdef";

const RECEIPT = {
  Items: [
    { label: "GIPITI Plus", price: 990, quantity: 1, amount: 990, vat: 0 },
  ],
  email: PAYER_EMAIL,
};

/** The widget `data` as the server builds it: ids plus the receipt, twice. */
const WIDGET_DATA = {
  sessionId: "sess_42",
  planName: "plus_monthly",
  kind: "subscription",
  CloudPayments: {
    CustomerReceipt: RECEIPT,
    recurrent: { interval: "Month", period: 1, customerReceipt: RECEIPT },
  },
};

/** Every field a pay notification can carry, the sensitive ones included. */
const FULL_PAYLOAD = {
  TransactionId: 3_141_592_653,
  Amount: 990,
  Currency: "RUB",
  PaymentAmount: "990.00",
  PaymentCurrency: "RUB",
  DateTime: "2026-12-08 09:15:00",
  CardId: "card_5f2a9c",
  CardFirstSix: "424242",
  CardLastFour: "4242",
  CardType: "Visa",
  CardExpDate: "12/29",
  CardProduct: "F",
  Issuer: "Test Bank",
  IssuerBankCountry: "RU",
  TestMode: false,
  Status: "Completed",
  OperationType: "Payment",
  GatewayName: "Tinkoff",
  PaymentMethod: "Sbp",
  InvoiceId: "inv_7",
  AccountId: "0b8f3c1e-6a0d-4c57-9d0e-2f1a5b7c9d11",
  SubscriptionId: "sc_8cf8a9338fb8ebf7202b08d09c938",
  Name: "IVAN PETROV",
  Email: PAYER_EMAIL,
  IpAddress: "203.0.113.24",
  IpCountry: "RU",
  IpCity: "Kazan",
  IpRegion: "Tatarstan",
  IpDistrict: "Volga",
  IpLatitude: "55.7887",
  IpLongitude: "49.1221",
  Description: `Подписка для ${PAYER_EMAIL}`,
  AuthCode: "A1B2C3",
  Token: CARD_TOKEN,
  Rrn: "634712345678",
  Data: JSON.stringify(WIDGET_DATA),
};

const SENSITIVE_KEYS = [
  "Token",
  "Email",
  "CardFirstSix",
  "CardLastFour",
  "CardId",
  "CardExpDate",
  "AuthCode",
  "Name",
  "IpAddress",
  "IpCountry",
  "IpCity",
  "IpRegion",
  "IpDistrict",
  "IpLatitude",
  "IpLongitude",
];

const SENSITIVE_VALUES = [
  CARD_TOKEN,
  PAYER_EMAIL,
  FULL_PAYLOAD.CardFirstSix,
  FULL_PAYLOAD.CardLastFour,
  FULL_PAYLOAD.CardId,
  FULL_PAYLOAD.CardExpDate,
  FULL_PAYLOAD.AuthCode,
  FULL_PAYLOAD.Name,
  FULL_PAYLOAD.IpAddress,
  FULL_PAYLOAD.IpCity,
  FULL_PAYLOAD.IpRegion,
  FULL_PAYLOAD.IpDistrict,
  FULL_PAYLOAD.IpLatitude,
  FULL_PAYLOAD.IpLongitude,
  "GIPITI Plus",
];

const SAFE_DATA = {
  sessionId: "sess_42",
  planName: "plus_monthly",
  kind: "subscription",
};

describe("toLogSafePayload", () => {
  it("returns exactly the safe fields of a full pay notification", () => {
    const logSafePayload = toLogSafePayload(FULL_PAYLOAD);

    expect(logSafePayload).toEqual({
      TransactionId: 3_141_592_653,
      Amount: 990,
      Currency: "RUB",
      OperationType: "Payment",
      Status: "Completed",
      AccountId: "0b8f3c1e-6a0d-4c57-9d0e-2f1a5b7c9d11",
      SubscriptionId: "sc_8cf8a9338fb8ebf7202b08d09c938",
      TestMode: false,
      GatewayName: "Tinkoff",
      PaymentMethod: "Sbp",
      Data: SAFE_DATA,
    });
  });

  it("returns none of the sensitive keys", () => {
    const logSafePayload = toLogSafePayload(FULL_PAYLOAD);

    for (const sensitiveKey of SENSITIVE_KEYS) {
      expect(logSafePayload).not.toHaveProperty(sensitiveKey);
    }
  });

  it("writes none of the sensitive values when serialised for a log", () => {
    const logLine = JSON.stringify(toLogSafePayload(FULL_PAYLOAD), null, 2);

    for (const sensitiveValue of SENSITIVE_VALUES) {
      expect(logLine).not.toContain(sensitiveValue);
    }
  });

  it("drops the receipt and the recurrent block of Data", () => {
    const { Data } = toLogSafePayload(FULL_PAYLOAD);

    expect(Data).not.toHaveProperty("CloudPayments");
    expect(JSON.stringify(Data)).not.toContain("CustomerReceipt");
  });

  it("reads Data given as an object", () => {
    const logSafePayload = toLogSafePayload({
      ...FULL_PAYLOAD,
      Data: WIDGET_DATA,
    });

    expect(logSafePayload.Data).toEqual(SAFE_DATA);
    expect(JSON.stringify(logSafePayload)).not.toContain(PAYER_EMAIL);
  });

  it("returns null Data when Data is missing", () => {
    const { Data: _omittedData, ...payloadWithoutData } = FULL_PAYLOAD;

    expect(toLogSafePayload(payloadWithoutData).Data).toBeNull();
  });

  it("returns null Data, not the raw text, when Data is not valid JSON", () => {
    const logSafePayload = toLogSafePayload({
      ...FULL_PAYLOAD,
      Data: `{"sessionId":"sess_42","email":"${PAYER_EMAIL}"`,
    });

    expect(logSafePayload.Data).toBeNull();
    expect(JSON.stringify(logSafePayload)).not.toContain(PAYER_EMAIL);
  });

  it("keeps the refund's payment transaction id", () => {
    const logSafePayload = toLogSafePayload({
      TransactionId: "900",
      PaymentTransactionId: "899",
      Amount: "990.00",
      AccountId: "0b8f3c1e-6a0d-4c57-9d0e-2f1a5b7c9d11",
      Email: PAYER_EMAIL,
    });

    expect(logSafePayload).toEqual({
      TransactionId: "900",
      PaymentTransactionId: "899",
      Amount: "990.00",
      AccountId: "0b8f3c1e-6a0d-4c57-9d0e-2f1a5b7c9d11",
      Data: null,
    });
  });

  it("keeps form-encoded string values as they arrived", () => {
    const logSafePayload = toLogSafePayload({
      TransactionId: "3141592653",
      Amount: "990.00",
      TestMode: "1",
      Token: CARD_TOKEN,
    });

    expect(logSafePayload).toEqual({
      TransactionId: "3141592653",
      Amount: "990.00",
      TestMode: "1",
      Data: null,
    });
  });

  it("drops a safe key whose value is an object or an array", () => {
    const logSafePayload = toLogSafePayload({
      AccountId: { Email: PAYER_EMAIL },
      Status: [CARD_TOKEN],
      Currency: "RUB",
    });

    expect(logSafePayload).toEqual({ Currency: "RUB", Data: null });
  });

  it.each([null, undefined, "Token=abc", 42, [FULL_PAYLOAD]])(
    "returns only null Data for a payload that is not an object: %j",
    (payload: unknown) => {
      expect(toLogSafePayload(payload)).toEqual({ Data: null });
    }
  );
});

describe("toLogSafeData", () => {
  it("keeps only the keys that are present", () => {
    const logSafeData = toLogSafeData(
      JSON.stringify({ kind: "topup", sessionId: "sess_7" })
    );

    expect(logSafeData).toEqual({ kind: "topup", sessionId: "sess_7" });
  });

  it("drops a safe key whose value is not a string", () => {
    const logSafeData = toLogSafeData({
      sessionId: { email: PAYER_EMAIL },
      planName: 7,
      kind: "topup",
    });

    expect(logSafeData).toEqual({ kind: "topup" });
  });

  it.each([
    "",
    "null",
    "42",
    '"text"',
    '["sessionId"]',
    "not json",
    7,
    null,
    undefined,
  ])(
    "returns null for Data that is not a JSON object: %j",
    (rawData: unknown) => {
      expect(toLogSafeData(rawData)).toBeNull();
    }
  );
});

describe("toLogSafePresence", () => {
  it("says a token and card digits arrived without their values", () => {
    const presence = toLogSafePresence(FULL_PAYLOAD);

    expect(presence).toEqual({ hasToken: true, hasCardLastFour: true });
    expect(JSON.stringify(presence)).not.toContain(CARD_TOKEN);
    expect(JSON.stringify(presence)).not.toContain(FULL_PAYLOAD.CardLastFour);
  });

  it.each([
    ["absent", {}],
    ["empty", { Token: "", CardLastFour: "" }],
    ["null", { Token: null, CardLastFour: null }],
    ["not a notification", "Token=abc"],
  ])("says neither arrived when they are %s", (_name, payload: unknown) => {
    expect(toLogSafePresence(payload)).toEqual({
      hasToken: false,
      hasCardLastFour: false,
    });
  });
});
