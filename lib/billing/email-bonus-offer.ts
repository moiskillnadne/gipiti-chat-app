import {
  DEFAULT_CURRENCY_CODE,
  EMAIL_CONFIRM_BONUS_MAJOR_UNITS,
  RUB_MINOR_UNITS,
} from "./constants";
import { formatCurrency, majorToMinorUnits } from "./money";

/**
 * The `cause` of the chat's `quota_exceeded` answer when the account can still
 * get the bonus for confirming the email. The server sets it, the chat reads it.
 */
export const EMAIL_BONUS_OFFER_CAUSE = "email_bonus_available";

/** The email bonus as the texts show it. It is offered on RUB balances only. */
export const formatEmailBonusAmount = (): string =>
  formatCurrency(
    majorToMinorUnits(EMAIL_CONFIRM_BONUS_MAJOR_UNITS, RUB_MINOR_UNITS),
    DEFAULT_CURRENCY_CODE,
    RUB_MINOR_UNITS
  );
