/**
 * A sign-up that already has this many bonus-eligible accounts from the same
 * address within the window gets no bonuses.
 */
export const SIGNUP_BONUS_ACCOUNTS_PER_ADDRESS = 2;

/**
 * Long on purpose: someone who signs up once a day from one address passes a
 * 24-hour window every time.
 */
export const SIGNUP_BONUS_ADDRESS_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const SIGNUP_BONUS_DEVICE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export type SignupBonusWithheldReason = "same_mailbox" | "device" | "address";

/** What the sign-up knows about where it came from. */
export type SignupSignals = {
  /** `toRateLimitIpKey` of the client address; null when it cannot be used. */
  ipKey: string | null;
  /** The device cookie's id; null for the API and for a missing cookie. */
  deviceId: string | null;
  /**
   * The analytics cookie's id, kept on the account to join it to its events.
   * No part of the bonus decision.
   */
  anonymousId?: string;
};

export type SignupBonusDecision =
  | { isWithheld: false; reason: null }
  | { isWithheld: true; reason: SignupBonusWithheldReason };

export type SignupBonusFacts = {
  /** Another account has the same canonical email. */
  hasSameMailbox: boolean;
  /** An account was made with this device cookie within the device window. */
  hasDeviceAccount: boolean;
  /** Bonus-eligible accounts from this address within the address window. */
  eligibleAddressAccounts: number;
  /** False when the address is unknown or is our own proxy's. */
  isAddressCheckable: boolean;
};

/**
 * Decides whether a new account gets the welcome, email and quiz bonuses.
 * The reasons are checked in order: same mailbox, device, address.
 */
export const decideSignupBonus = ({
  hasSameMailbox,
  hasDeviceAccount,
  eligibleAddressAccounts,
  isAddressCheckable,
}: SignupBonusFacts): SignupBonusDecision => {
  if (hasSameMailbox) {
    return { isWithheld: true, reason: "same_mailbox" };
  }

  if (hasDeviceAccount) {
    return { isWithheld: true, reason: "device" };
  }

  if (
    isAddressCheckable &&
    eligibleAddressAccounts >= SIGNUP_BONUS_ACCOUNTS_PER_ADDRESS
  ) {
    return { isWithheld: true, reason: "address" };
  }

  return { isWithheld: false, reason: null };
};
