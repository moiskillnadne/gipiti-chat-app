import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getUserById } from "@/server/modules/users/queries/get-by-id";
import { TimeoutError, withTimeout } from "@/server/with-timeout";
import { getBalance } from "./balance";

// A refused image and the end of a cut answer wait for this check, and the
// database has no statement timeout.
const OFFER_CHECK_TIMEOUT_MS = 1500;

const readIsBonusPayable = async (userId: string): Promise<boolean> => {
  const account = await getUserById(userId);
  if (
    !account?.email ||
    account.emailVerified ||
    account.signupBonusWithheldReason
  ) {
    return false;
  }

  const summary = await getBalance(userId);
  const currencyCode = summary?.currencyCode ?? DEFAULT_CURRENCY_CODE;

  return currencyCode === DEFAULT_CURRENCY_CODE;
};

/**
 * Whether confirming the email would really pay this account the bonus: it has
 * an unconfirmed email, the new-user bonuses were not withheld at sign-up and
 * its balance is in RUB (an account without a balance row gets a RUB one). Read
 * from the database: the session's `emailVerified` can be stale.
 *
 * It only picks the text of a refusal, so it never throws and does not wait
 * long: on a failure or a timeout the answer is false.
 */
export const canGetEmailBonus = async (userId: string): Promise<boolean> => {
  try {
    return await withTimeout(
      readIsBonusPayable(userId),
      OFFER_CHECK_TIMEOUT_MS
    );
  } catch (error) {
    console.warn("[email-bonus] offer not checked", {
      userId,
      isTimeout: error instanceof TimeoutError,
      error,
    });
    return false;
  }
};
