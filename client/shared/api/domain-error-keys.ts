import type { ApiErrorMessageKey } from "@/client/shared/api/errors";

/**
 * Texts for refusals that say why in `data.reason` (uploads, project limit, payments,
 * voice input, API keys).
 * They sit beside the code-based keys of `errors.ts` and are part of the same
 * `api.*` set, which a test compares with `messages/ru.errors.json`.
 */
export const DOMAIN_API_ERROR_MESSAGE_KEYS = {
  uploadFailed: "api.uploadFailed",
  uploadEmptyFile: "api.uploadEmptyFile",
  uploadTooLarge: "api.uploadTooLarge",
  uploadUnsupportedChatType: "api.uploadUnsupportedChatType",
  uploadUnreadableImage: "api.uploadUnreadableImage",
  uploadUnsupportedProjectType: "api.uploadUnsupportedProjectType",
  uploadTooManyPending: "api.uploadTooManyPending",
  uploadStoreUnavailable: "api.uploadStoreUnavailable",
  projectLimitReached: "api.projectLimitReached",
  projectsLoadFailed: "api.projectsLoadFailed",
  projectCreateFailed: "api.projectCreateFailed",
  projectSaveFailed: "api.projectSaveFailed",
  projectDeleteFailed: "api.projectDeleteFailed",
  projectSearchFailed: "api.projectSearchFailed",
  projectFileLimitReached: "api.projectFileLimitReached",
  paymentAlreadySubscribed: "api.paymentAlreadySubscribed",
  paymentInvalidPlan: "api.paymentInvalidPlan",
  paymentRetry: "api.paymentRetry",
  paymentTooManyAttempts: "api.paymentTooManyAttempts",
  paymentInvalidAmount: "api.paymentInvalidAmount",
  paymentTopupUnavailable: "api.paymentTopupUnavailable",
  paymentSubscriptionRequired: "api.paymentSubscriptionRequired",
  voiceDailyLimit: "api.voiceDailyLimit",
  voiceUnavailable: "api.voiceUnavailable",
  voiceEmailNotVerified: "api.voiceEmailNotVerified",
  apiKeyInvalidPassword: "api.apiKeyInvalidPassword",
  apiKeysUnavailable: "api.apiKeysUnavailable",
  apiKeyEmailNotVerified: "api.apiKeyEmailNotVerified",
  apiKeySubscriptionRequired: "api.apiKeySubscriptionRequired",
  apiKeyPurchaseRequired: "api.apiKeyPurchaseRequired",
  apiKeyNoBalance: "api.apiKeyNoBalance",
  apiKeyLimitReached: "api.apiKeyLimitReached",
  apiKeyInvalidName: "api.apiKeyInvalidName",
  apiKeyInvalidSpendLimit: "api.apiKeyInvalidSpendLimit",
  apiKeyInvalidExpiry: "api.apiKeyInvalidExpiry",
  apiKeyTooManyRequestsSeconds: "api.apiKeyTooManyRequestsSeconds",
  apiKeyTooManyRequestsMinutes: "api.apiKeyTooManyRequestsMinutes",
  apiKeyTooManyRequestsHours: "api.apiKeyTooManyRequestsHours",
  apiKeyLimiterUnavailable: "api.apiKeyLimiterUnavailable",
} as const satisfies Record<string, ApiErrorMessageKey>;
