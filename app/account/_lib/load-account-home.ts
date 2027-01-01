import { checkReferralFlag } from "@/app/account/_lib/check-referral-flag";
import { checkTopupAltPaymentsFlag } from "@/app/account/_lib/check-topup-alt-payments-flag";
import {
  type ApiCardData,
  loadApiCardData,
} from "@/app/account/_lib/load-api-card-data";
import {
  type BalanceSummary,
  loadBalanceSummary,
} from "@/app/account/_lib/load-balance-page-data";
import { getAppRelease } from "@/lib/app-release/get-app-release";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { ONBOARDING_QUIZ_KEY } from "@/lib/quiz/types";
import { readAppPageFlag } from "@/server/flags";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { getQuizResponse } from "@/server/modules/quiz/queries/get-quiz-response";
import type {
  IntegrationsRowData,
  MemoryRowData,
  SectionValue,
} from "./account-sections";
import { loadIntegrationsRow } from "./load-integrations-row";
import { loadMemoryRow } from "./load-memory-row";
import { loadSpendingRowValue } from "./load-spending-row-value";

const DEFAULT_MINOR_UNITS = 2;

export type AccountHomeData = BalanceSummary & {
  currencyCode: string;
  /** The exponent of the balance's currency. */
  minorUnits: number;
  /** The exponent of the currency the payment widget charges. */
  topupMinorUnits: number;
  isQuizCompleted: boolean;
  apiKeys: ApiCardData | null;
  spending: SectionValue | null;
  memory: MemoryRowData;
  integrations: IntegrationsRowData | null;
  isInviteEnabled: boolean;
  /** The row of the Android app is shown. */
  isAppPageOffered: boolean;
  hasAlternativePaymentMethods: boolean;
};

/** A quiz that cannot be read is not offered; the home must still render. */
const loadIsQuizCompleted = async (userId: string): Promise<boolean> => {
  try {
    const response = await getQuizResponse({
      userId,
      quizKey: ONBOARDING_QUIZ_KEY,
    });

    return response !== null;
  } catch (error) {
    console.error("[account] Could not read the quiz answers", {
      userId,
      error,
    });

    return true;
  }
};

/** Everything the account column reads. */
export const loadAccountHome = async (
  userId: string
): Promise<AccountHomeData> => {
  const [
    summary,
    isQuizCompleted,
    apiKeys,
    spending,
    hasAlternativePaymentMethods,
    memory,
    integrations,
    isInviteEnabled,
    isAppPageOn,
  ] = await Promise.all([
    loadBalanceSummary(),
    loadIsQuizCompleted(userId),
    loadApiCardData(),
    loadSpendingRowValue(),
    checkTopupAltPaymentsFlag(),
    loadMemoryRow(),
    loadIntegrationsRow(),
    checkReferralFlag(),
    // With no release there is nothing to ask the flag about.
    getAppRelease() ? readAppPageFlag() : false,
  ]);
  const { balance, topup } = summary;
  const currencyCode = balance?.total.currencyCode ?? DEFAULT_CURRENCY_CODE;
  const [minorUnits, topupMinorUnits] = await Promise.all([
    balance ? getMinorUnits(currencyCode) : DEFAULT_MINOR_UNITS,
    topup ? getMinorUnits(topup.min.currencyCode) : DEFAULT_MINOR_UNITS,
  ]);

  return {
    ...summary,
    currencyCode,
    minorUnits,
    topupMinorUnits,
    isQuizCompleted,
    apiKeys,
    spending,
    memory,
    integrations,
    isInviteEnabled,
    isAppPageOffered: isAppPageOn,
    hasAlternativePaymentMethods,
  };
};
