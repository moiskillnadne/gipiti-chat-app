import type { InferContractRouterOutputs } from "@orpc/contract";

import type { v1Contract } from "@/client/shared/api/contract";

/** What each v1 procedure answers with, inferred from the contract. */
export type ApiOutputs = InferContractRouterOutputs<typeof v1Contract>;

/** A prompt of the catalogue as it arrives on the wire. */
export type PromptDto = ApiOutputs["prompts"]["list"]["items"][number];

/** The caller's favourite prompts as they arrive on the wire. */
export type FavoritePromptsDto = ApiOutputs["me"]["favoritePrompts"]["list"];

/** One page of the caller's chats, newest first. */
export type ChatListDto = ApiOutputs["chats"]["list"];

/** A chat of the sidebar history as it arrives on the wire. */
export type ChatDto = ChatListDto["items"][number];

/** The votes of one chat as they arrive on the wire. */
export type ChatVotesDto = ApiOutputs["chats"]["votes"]["list"];

/** The vote on one message as it arrives on the wire. */
export type VoteDto = ChatVotesDto["items"][number];

/** The balance and the spend progress, as `GET /me/billing/balance` answers. */
export type BillingBalanceDto = ApiOutputs["me"]["billing"]["balance"]["get"];

/** Both pools and the total of a balance that exists. */
export type BalanceDto = NonNullable<BillingBalanceDto["balance"]>;

/** An amount of money: minor units and the ISO 4217 code. */
export type MoneyDto = BalanceDto["total"];

/** One page of the caller's balance transactions, newest first. */
export type TransactionListDto =
  ApiOutputs["me"]["billing"]["transactions"]["list"];

/** A balance transaction as it arrives on the wire. */
export type TransactionDto = TransactionListDto["items"][number];

/** What one month's usage cost, by type. */
export type SpendingDto = ApiOutputs["me"]["billing"]["spending"]["get"];

/** The same month, day by day. */
export type SpendingDaysDto =
  ApiOutputs["me"]["billing"]["spending"]["days"]["get"];

/** One day of that list. */
export type SpendingDayDto = SpendingDaysDto["days"][number];

/** What one chat or API key cost on one day. */
export type SpendingItemDto = SpendingDayDto["items"][number];

/** One page of the caller's card charges, newest first. */
export type CardPaymentListDto =
  ApiOutputs["me"]["billing"]["payments"]["list"];

/** A card charge as it arrives on the wire. */
export type CardPaymentDto = CardPaymentListDto["items"][number];

/** The caller's latest subscription, or null when they never subscribed. */
export type SubscriptionDto = NonNullable<
  ApiOutputs["me"]["subscription"]["get"]["subscription"]
>;

/** The top-up bounds of the signed-in user (null for a currency that cannot top up). */
export type TopupBoundsDto = ApiOutputs["me"]["get"]["topup"];

/** Whether the account may see the payment window, and with what facts. */
export type PaywallDto = ApiOutputs["me"]["paywall"]["get"];

/** The caller's invite link, its totals and who came through it. */
export type ReferralSummaryDto = ApiOutputs["me"]["referral"]["get"];

/** One invited account; nothing identifies the person. */
export type ReferralFriendDto = ReferralSummaryDto["friends"][number];

/** A project as it arrives on the wire. */
export type ProjectDto = ApiOutputs["projects"]["get"];

/** A file of a project as it arrives on the wire. */
export type ProjectFileDto =
  ApiOutputs["projects"]["files"]["list"]["items"][number];

/** The caller's API keys, the access state, the limits and the summary. */
export type ApiKeyListDto = ApiOutputs["me"]["apiKeys"]["list"];

/** An API key as it arrives on the wire (never carries the full secret). */
export type ApiKeyDto = ApiKeyListDto["items"][number];

/** What making a key answers with: the key and, once, its full secret. */
export type CreatedApiKeyDto = ApiOutputs["me"]["apiKeys"]["create"];

/** The models the public API serves, with their prices. */
export type ApiModelListDto = ApiOutputs["apiModels"]["list"];

/** One model of that list. */
export type ApiModelDto = ApiModelListDto["items"][number];

/** A plan on sale, as `GET /plans` answers. */
export type PlanDto = ApiOutputs["plans"]["list"]["items"][number];

/** A payment the client pays through the widget, as `POST /payment-intents` answers. */
export type PaymentIntentDto = ApiOutputs["paymentIntents"]["create"];

/** What the widget is opened with: `cloudpayments` of a payment intent. */
export type CloudPaymentsWidgetDto = PaymentIntentDto["cloudpayments"];

/** The state of a payment, as `GET /payment-intents/{intentId}` answers. */
export type PaymentIntentStatusDto = ApiOutputs["paymentIntents"]["get"];

/** The services the caller can connect and whether they may. */
export type IntegrationListDto = ApiOutputs["me"]["integrations"]["list"];

/** One service of that list. */
export type IntegrationDto = IntegrationListDto["items"][number];

/** A change in a connected service, waiting for an answer or decided. */
export type IntegrationActionDto =
  ApiOutputs["me"]["integrations"]["actions"]["get"];

/** Every memory of the caller with its size, as `GET /memories` answers. */
export type MemoriesDto = ApiOutputs["memory"]["list"];

/** One memory with its facts, as `GET /memory` answers. */
export type MemoryListDto = ApiOutputs["memory"]["list"];
export type MemoryDto = ApiOutputs["memory"]["get"];

/** One remembered fact as it arrives on the wire. */
export type MemoryFactDto = MemoryDto["items"][number];

export type SignInMethodsDto = ApiOutputs["me"]["signInMethods"]["list"];

/** The consent to GIPITI's letters, as `GET /me/email-preferences` answers. */
export type EmailPreferencesDto = ApiOutputs["me"]["emailPreferences"]["get"];
