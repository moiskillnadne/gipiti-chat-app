import type { AnalyticsFlags } from "@/core/analytics/flags";
import {
  INTEGRATION_FLAGS,
  isAnswerStepsEnabled,
  isApiKeysEnabled,
  isChatQuestionsEnabled,
  isChatSearchEnabled,
  isClaudeThoughtTitlesEnabled,
  isPaywallEnabled,
  isReferralProgramEnabled,
  isRetentionDiscountEnabled,
  isSubscriptionAltPaymentsEnabled,
  isTopupAltPaymentsEnabled,
} from "@/server/flags";

/**
 * The user-targeted flags that analytics attaches to events. A new feature
 * flag that targets `user.id` is added here. `isSignupEnabled` is global and
 * says nothing about a visitor, so it is not listed.
 */
const USER_TARGETED_FLAGS: Readonly<Record<string, () => Promise<boolean>>> = {
  isAnswerStepsEnabled,
  isApiKeysEnabled,
  isChatQuestionsEnabled,
  isChatSearchEnabled,
  isClaudeThoughtTitlesEnabled,
  isPaywallEnabled,
  isReferralProgramEnabled,
  isRetentionDiscountEnabled,
  isSubscriptionAltPaymentsEnabled,
  isTopupAltPaymentsEnabled,
  ...Object.fromEntries(
    Object.values(INTEGRATION_FLAGS).map((integrationFlag) => [
      integrationFlag.key,
      integrationFlag,
    ])
  ),
};

/**
 * Evaluates the visitor's flags, each on its own: a flag that cannot be read
 * is left out and logged. Never throws.
 */
export const readAnalyticsFlags = async (): Promise<AnalyticsFlags> => {
  const entries = await Promise.all(
    Object.entries(USER_TARGETED_FLAGS).map(
      async ([flagName, evaluate]): Promise<[string, boolean] | null> => {
        try {
          return [flagName, await evaluate()];
        } catch (error) {
          console.error(
            `[analytics] Could not evaluate the ${flagName} flag`,
            error
          );

          return null;
        }
      }
    )
  );

  return Object.fromEntries(entries.filter((entry) => entry !== null));
};
