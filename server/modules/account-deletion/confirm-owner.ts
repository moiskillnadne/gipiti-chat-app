import {
  checkSignInCodeGuessRateLimit,
  checkSignInCodeMailboxGuessRateLimit,
  type RateLimitResult,
} from "@/server/http/rate-limit";
import { findDeletionAttempt } from "@/server/modules/account-deletion/queries/deletion-attempts";
import { authenticateCredentials } from "@/server/modules/auth/authenticate-credentials";
import { takeCodeCheck } from "@/server/modules/auth/external/queries/sign-in-codes";
import { verifyToken } from "@/server/modules/auth/reset-token";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

/** What the caller proves it is them with. */
export type DeletionProof = { password: string } | { code: string };

export type ConfirmOwnerResult =
  /** The version the proof was read under. */
  | { status: "confirmed"; tokenVersion: number }
  | { status: "invalid_password" }
  | { status: "invalid_code" }
  | { status: "rate_limited" }
  | { status: "limiter_unavailable" }
  | { status: "no_account" };

const toRefusal = ({ isUnavailable }: RateLimitResult): ConfirmOwnerResult =>
  isUnavailable
    ? { status: "limiter_unavailable" }
    : { status: "rate_limited" };

/** A code proves only an account that has no password. */
const confirmByCode = async ({
  userId,
  code,
  ip,
}: {
  userId: string;
  code: string;
  ip: string | null;
}): Promise<ConfirmOwnerResult> => {
  const found = await getUserById(userId);
  if (!found) {
    return { status: "no_account" };
  }
  const attempt =
    found.password === null
      ? await findDeletionAttempt(userId, found.tokenVersion)
      : null;
  if (!attempt) {
    return { status: "invalid_code" };
  }
  const senderLimit = await checkSignInCodeGuessRateLimit({
    ip,
    serviceAccount: null,
  });
  if (!senderLimit.success) {
    return toRefusal(senderLimit);
  }
  // Five checks a code; an expired or used up one is simply wrong.
  const check = await takeCodeCheck(attempt.id, new Date());
  if (!check) {
    return { status: "invalid_code" };
  }
  const mailboxLimit = await checkSignInCodeMailboxGuessRateLimit(
    check.email,
    "first-password"
  );
  if (!mailboxLimit.success) {
    return toRefusal(mailboxLimit);
  }

  return verifyToken(code, check.codeHash)
    ? { status: "confirmed", tokenVersion: found.tokenVersion }
    : { status: "invalid_code" };
};

/** The password, checked under the login limits as key creation does it. */
const confirmByPassword = async ({
  userId,
  password,
  ip,
}: {
  userId: string;
  password: string;
  ip: string | null;
}): Promise<ConfirmOwnerResult> => {
  const found = await getUserById(userId);
  if (!found) {
    return { status: "no_account" };
  }
  const authentication = await authenticateCredentials({
    email: found.email,
    password,
    ip,
  });
  if (
    authentication.status === "rate_limited" ||
    authentication.status === "limiter_unavailable"
  ) {
    return { status: authentication.status };
  }
  if (
    authentication.status !== "authenticated" ||
    authentication.account.id !== userId
  ) {
    return { status: "invalid_password" };
  }

  return {
    status: "confirmed",
    tokenVersion: authentication.account.tokenVersion,
  };
};

export const confirmOwner = ({
  userId,
  proof,
  ip,
}: {
  userId: string;
  proof: DeletionProof;
  ip: string | null;
}): Promise<ConfirmOwnerResult> =>
  "password" in proof
    ? confirmByPassword({ userId, password: proof.password, ip })
    : confirmByCode({ userId, code: proof.code, ip });
