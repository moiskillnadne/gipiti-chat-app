import {
  DEFAULT_CURRENCY_CODE,
  WELCOME_GRANT_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import { ChatSDKError } from "@/lib/errors";
import type { UtmData } from "@/lib/utm/constants";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import { type User, user } from "@/server/db/schema";
import {
  isUniqueViolation,
  isUniqueViolationOf,
} from "@/server/db/unique-violation";
import { generateHashedPassword } from "@/server/db/utils";
import { canonicalizeEmail } from "@/server/modules/auth/canonical-email";
import { normalizeEmail } from "@/server/modules/auth/normalize-email";
import type { RegistrationGeo } from "@/server/modules/auth/registration-geo";
import {
  decideSignupBonus,
  SIGNUP_BONUS_ADDRESS_WINDOW_MS,
  SIGNUP_BONUS_DEVICE_WINDOW_MS,
  type SignupBonusWithheldReason,
  type SignupSignals,
} from "@/server/modules/auth/signup-bonus-policy";
import { creditBalance, ensureBalance } from "@/server/modules/billing/balance";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  countRecentEligibleAccountsFromAddress,
  hasOtherAccountWithCanonicalEmail,
  hasRecentAccountWithDevice,
  lockSignupKey,
} from "@/server/modules/users/queries/signup-bonus-signals";
import type { SignupPlatform } from "@/server/modules/users/signup-platform";

/**
 * Raised when an address is already registered. The register action pre-checks
 * with `getUserByEmail`, but that check and the insert are not atomic — two
 * concurrent submissions of the same address both pass it. The unique index is
 * what actually decides, so the race loser surfaces here instead of as an
 * opaque database failure.
 */
export class DuplicateEmailError extends Error {
  constructor(email: string) {
    super(`Email already registered: ${email}`);
    this.name = "DuplicateEmailError";
  }
}

type NewUserValues = {
  email: string;
  /** Null for an account made through a sign-in service. */
  hashedPassword: string | null;
  /** Set when the sign-up itself proved the mailbox. */
  isEmailVerified?: boolean;
  utmData?: UtmData;
  registrationGeo?: RegistrationGeo;
  signupPlatform?: SignupPlatform;
  emailCanonical: string;
  signals: SignupSignals;
  bonusWithheldReason: SignupBonusWithheldReason | null;
};

/**
 * Insert the `User` row on the given executor.
 *
 * @throws DuplicateEmailError when the address already has an account
 * @throws ChatSDKError for any other insert failure
 */
const insertUser = async (
  executor: DatabaseExecutor,
  {
    email,
    hashedPassword,
    isEmailVerified,
    utmData,
    registrationGeo,
    signupPlatform,
    emailCanonical,
    signals,
    bonusWithheldReason,
  }: NewUserValues
): Promise<User> => {
  try {
    const [created] = await executor
      .insert(user)
      .values({
        email,
        password: hashedPassword,
        ...(isEmailVerified && { emailVerified: true }),
        ...(utmData && {
          utmSource: utmData.utmSource,
          utmMedium: utmData.utmMedium,
          utmCampaign: utmData.utmCampaign,
          utmContent: utmData.utmContent,
          utmTerm: utmData.utmTerm,
        }),
        ...(registrationGeo && {
          registrationCountry: registrationGeo.country,
          registrationRegion: registrationGeo.region,
          registrationCity: registrationGeo.city,
          registrationLanguage: registrationGeo.language,
        }),
        ...(signupPlatform !== undefined && { signupPlatform }),
        emailCanonical,
        signupIpKey: signals.ipKey,
        signupDeviceId: signals.deviceId,
        ...(signals.anonymousId !== undefined && {
          signupAnonymousId: signals.anonymousId,
        }),
        signupBonusWithheldReason: bonusWithheldReason,
      })
      .returning();

    return created;
  } catch (error) {
    // Never fall through to the generic failure: the caller must tell an
    // address that already has an account apart from a database failure.
    // A collision of the generated referral code is the one unique violation
    // that says nothing about the address.
    if (
      isUniqueViolation(error) &&
      !isUniqueViolationOf(error, "user_referral_code_unique_idx")
    ) {
      throw new DuplicateEmailError(email);
    }

    throw new ChatSDKError("bad_request:database", "Failed to create user");
  }
};

/** What a sign-up writes besides the account, in the account's transaction. */
export type AccountCreationHooks = {
  /** Runs first: locks that must be taken before the sign-up's own. */
  beforeSignupLocks: (tx: DatabaseExecutor) => Promise<void>;
  /** Runs after the account exists; a throw rolls the whole sign-up back. */
  afterInsert: (tx: DatabaseExecutor, created: User) => Promise<void>;
};

type NewAccountInput = {
  email: string;
  /** Null for an account made through a sign-in service. */
  password: string | null;
  isEmailVerified?: boolean;
  hooks?: AccountCreationHooks;
  utmData?: UtmData;
  registrationGeo?: RegistrationGeo;
  /** Set for a sign-up through the API; its welcome grant is deferred. */
  signupPlatform?: SignupPlatform;
  /** Where the sign-up came from; decides whether the bonuses are paid. */
  signals: SignupSignals;
};

type BonusDecisionOutcome = {
  reason: SignupBonusWithheldReason | null;
  addressAccounts: number;
};

/**
 * Reads the signals of earlier sign-ups and decides the bonuses. Runs in the
 * account's transaction, after the address lock, so a parallel sign-up from
 * the same address waits and then sees this account.
 */
const decideBonusForNewAccount = async (
  executor: DatabaseExecutor,
  emailCanonical: string,
  { ipKey, deviceId }: SignupSignals
): Promise<BonusDecisionOutcome> => {
  const now = Date.now();
  const hasSameMailbox = await hasOtherAccountWithCanonicalEmail(
    executor,
    emailCanonical
  );
  const hasDeviceAccount =
    deviceId !== null &&
    (await hasRecentAccountWithDevice(
      executor,
      deviceId,
      new Date(now - SIGNUP_BONUS_DEVICE_WINDOW_MS)
    ));
  const addressAccounts =
    ipKey === null
      ? 0
      : await countRecentEligibleAccountsFromAddress(
          executor,
          ipKey,
          new Date(now - SIGNUP_BONUS_ADDRESS_WINDOW_MS)
        );
  const decision = decideSignupBonus({
    hasSameMailbox,
    hasDeviceAccount,
    eligibleAddressAccounts: addressAccounts,
    isAddressCheckable: ipKey !== null,
  });

  return { reason: decision.reason, addressAccounts };
};

/**
 * Writes the `User` row and its balance row in one transaction, and credits
 * the welcome grant in the same transaction unless the account is created
 * with a sign-up platform.
 */
const createAccount = async ({
  email,
  password,
  isEmailVerified,
  hooks,
  utmData,
  registrationGeo,
  signupPlatform,
  signals,
}: NewAccountInput): Promise<User> => {
  // Hashed before the transaction: bcrypt is slow and must not hold a
  // connection.
  const hashedPassword =
    password === null ? null : generateHashedPassword(password);
  const normalizedEmail = normalizeEmail(email);
  const emailCanonical = canonicalizeEmail(email);

  // Every query below goes through `tx`. A query through `db` here would wait
  // for a second pool connection while this transaction holds the first.
  return await db.transaction(async (tx) => {
    await hooks?.beforeSignupLocks(tx);

    // One fixed order in every sign-up: mailbox, device, address.
    await lockSignupKey(tx, "mail", emailCanonical);
    if (signals.deviceId !== null) {
      await lockSignupKey(tx, "device", signals.deviceId);
    }
    if (signals.ipKey !== null) {
      await lockSignupKey(tx, "ip", signals.ipKey);
    }

    const { reason, addressAccounts } = await decideBonusForNewAccount(
      tx,
      emailCanonical,
      signals
    );

    const newUser = await insertUser(tx, {
      email: normalizedEmail,
      hashedPassword,
      isEmailVerified,
      utmData,
      registrationGeo,
      signupPlatform,
      emailCanonical,
      signals,
      bonusWithheldReason: reason,
    });

    console.info("[signup] bonus", {
      userId: newUser.id,
      decision: reason === null ? "granted" : "withheld",
      reason,
      ipKey: signals.ipKey,
      addressAccounts30d: addressAccounts,
      hasDeviceId: signals.deviceId !== null,
      platform: signupPlatform ?? "web",
    });

    // Seed the currency-based balance with a zeroed row.
    await ensureBalance(newUser.id, DEFAULT_CURRENCY_CODE, tx);

    await hooks?.afterInsert(tx, newUser);

    // The welcome grant of an API sign-up waits for the email to be verified
    // (`grantDeferredWelcomeBonus`). A withheld account gets no grant at all.
    if (signupPlatform !== undefined || reason !== null) {
      return newUser;
    }

    // Credited to the persistent top-up pool, so it never resets.
    const minorUnits = await getMinorUnits(DEFAULT_CURRENCY_CODE, tx);
    await creditBalance(
      {
        userId: newUser.id,
        pool: "topup",
        amount: majorToMinorUnits(WELCOME_GRANT_MAJOR_UNITS, minorUnits),
        type: "welcome",
        description: "Welcome grant",
      },
      tx
    );

    return newUser;
  });
};

/**
 * Create an account together with its balance row and one-time welcome grant.
 * This is the website's sign-up.
 *
 * All three are written in one transaction: a failure after the insert rolls
 * the account back, and the same email can sign up again. An account that
 * outlived a failed grant could not be repaired, because the register action
 * reports a failure and every retry then finds the email taken.
 *
 * A repeat sign-up (same mailbox, device or address) still gets the account
 * but no welcome grant, and no later email or quiz bonus either: the decision
 * is stored in `signup_bonus_withheld_reason` and every grant reads it. See
 * `decideSignupBonus`.
 *
 * @throws DuplicateEmailError when the address already has an account; nothing
 * is granted
 */
// biome-ignore lint/nursery/useMaxParams: the characterization tests pin this positional signature, with the signals as its 5th argument
export function createUser(
  email: string,
  password: string,
  utmData: UtmData | undefined,
  registrationGeo: RegistrationGeo | undefined,
  signals: SignupSignals
): Promise<User> {
  return createAccount({ email, password, utmData, registrationGeo, signals });
}

/**
 * Create an account for a sign-up through a sign-in service: no password, and
 * the same balance row, bonus decision and welcome grant as the website's.
 * `hooks` write the identity in the same transaction. With `signupPlatform`
 * (the mobile app) no grant is credited here, as for an API sign-up.
 *
 * @throws DuplicateEmailError when the address already has an account
 */
export function createExternalUser(
  input: Required<
    Pick<NewAccountInput, "email" | "isEmailVerified" | "hooks" | "signals">
  > &
    Pick<NewAccountInput, "utmData" | "registrationGeo" | "signupPlatform">
): Promise<User> {
  return createAccount({ ...input, password: null });
}

/**
 * Create an account for a sign-up through the API: the same account and
 * balance row, with `signup_platform` recorded and **no welcome grant yet**.
 * The grant is credited when the email is verified.
 *
 * The API is easy to script, and a script must not be paid for an address
 * nobody reads; a verified mailbox is what the grant waits for.
 *
 * @throws DuplicateEmailError when the address already has an account
 */
export function createUserWithDeferredWelcomeGrant(
  input: Required<
    Pick<NewAccountInput, "email" | "signupPlatform" | "signals">
  > &
    Pick<NewAccountInput, "utmData" | "registrationGeo"> & { password: string }
): Promise<User> {
  return createAccount(input);
}
