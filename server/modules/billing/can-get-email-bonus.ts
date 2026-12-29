import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getUserById } from "@/server/modules/users/queries/get-by-id";
import { getBalance } from "./balance";

/**
 * Whether confirming the email would really pay this account the bonus: it has
 * an unconfirmed email, the new-user bonuses were not withheld at sign-up and
 * its balance is in RUB (an account without a balance row gets a RUB one). Read
 * from the database: the session's `emailVerified` can be stale.
 *
 * It only picks the text of a refusal, so it never throws: on a failure the
 * answer is false.
 */
export const canGetEmailBonus = async (userId: string): Promise<boolean> => {
  try {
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
  } catch (error) {
    console.warn("[email-bonus] offer not checked", { userId, error });
    return false;
  }
};
