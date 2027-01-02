"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type ResendVerificationActionState,
  resendVerificationCode,
  type VerifyEmailActionState,
  verifyEmail,
} from "@/app/(auth)/actions";
import { track } from "@/client/shared/analytics/analytics";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  GiftIcon,
  MailIcon,
  RefreshIcon,
  XIcon,
} from "@/components/billing/icons";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import { readConsentOffer } from "../_lib/read-consent-offer";
import styles from "../verify-email.module.css";
import { ConsentCheckbox } from "./consent-checkbox";
import { OtpInputs, type OtpStatus } from "./otp-inputs";

const CODE_LENGTH = 6;
const RESEND_SECONDS = 60;
const OK_TO_DONE_MS = 650;
const ERROR_RESET_MS = 1100;

const VERIFY_INITIAL: VerifyEmailActionState = { status: "idle" };
const RESEND_INITIAL: ResendVerificationActionState = { status: "idle" };

const emptyDigits = (): string[] => new Array<string>(CODE_LENGTH).fill("");

export type VerifyEmailClientProps = {
  email: string;
  /** Null when the account gets no bonus: the reward lines are not shown. */
  bonusAmount: string | null;
};

export function VerifyEmailClient({
  email,
  bonusAmount,
}: VerifyEmailClientProps) {
  const t = useTranslations("auth.subscription.verifyEmail");
  const router = useRouter();
  const { update } = useSession();

  const [digits, setDigits] = useState<string[]>(emptyDigits);
  const [status, setStatus] = useState<OtpStatus>("idle");
  const [isDone, setIsDone] = useState(false);
  const [isConsentOffered, setIsConsentOffered] = useState(false);
  // One read for the page, however often the effect below runs.
  const consentOffer = useRef<Promise<boolean> | null>(null);
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [errorKey, setErrorKey] = useState<"statusError" | "statusExpired">(
    "statusError"
  );

  const [verifyState, verifyAction, isVerifying] = useActionState(
    verifyEmail,
    VERIFY_INITIAL
  );
  const [resendState, resendAction] = useActionState(
    resendVerificationCode,
    RESEND_INITIAL
  );

  const lastResendStatus =
    useRef<ResendVerificationActionState["status"]>("idle");

  // `update` changes with every session it reads, and it is a dependency of the
  // effect below: without this the screen would ask for the session every second.
  const isSessionRefreshed = useRef(false);

  // Reported on its own effect: the one below re-runs when `t` or `update`
  // change, and the ref keeps a repeat run from reporting a result twice.
  const lastTrackedVerifyState = useRef<VerifyEmailActionState | null>(null);
  useEffect(() => {
    if (lastTrackedVerifyState.current === verifyState) {
      return;
    }
    lastTrackedVerifyState.current = verifyState;

    if (verifyState.status === "success") {
      track("email_verified", {});
    }
  }, [verifyState]);

  // Resend cooldown countdown.
  useEffect(() => {
    if (seconds <= 0) {
      return;
    }
    const timer = setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  const submitCode = useCallback(
    (code: string): void => {
      if (code.length !== CODE_LENGTH) {
        return;
      }
      setStatus("verifying");
      const payload = new FormData();
      payload.set("email", email);
      payload.set("code", code);
      verifyAction(payload);
    },
    [email, verifyAction]
  );

  // React to verification results.
  useEffect(() => {
    const { status: resultStatus } = verifyState;

    if (resultStatus === "success" || resultStatus === "already_verified") {
      setStatus("ok");
      // No bonus means no letters either: nothing to read.
      consentOffer.current ??=
        bonusAmount === null ? Promise.resolve(false) : readConsentOffer();
      const offer = consentOffer.current;
      let isCancelled = false;
      const timer = setTimeout(async () => {
        const isOffered = await offer;
        if (isCancelled) {
          return;
        }
        setIsConsentOffered(isOffered);
        setIsDone(true);
        // Best-effort JWT refresh so the dashboard sees the verified state.
        // The empty payload makes it a POST, which is what tells the server
        // to re-read the claims from the database; it carries no claims.
        if (isSessionRefreshed.current) {
          return;
        }
        isSessionRefreshed.current = true;
        update({}).catch(() => {
          // Ignored — the next navigation re-reads the session from the cookie.
        });
      }, OK_TO_DONE_MS);
      return () => {
        isCancelled = true;
        clearTimeout(timer);
      };
    }

    if (resultStatus === "invalid_code" || resultStatus === "expired_code") {
      setErrorKey(
        resultStatus === "expired_code" ? "statusExpired" : "statusError"
      );
      setStatus("error");
      const timer = setTimeout(() => {
        setDigits(emptyDigits());
        setStatus("idle");
      }, ERROR_RESET_MS);
      return () => clearTimeout(timer);
    }

    if (resultStatus === "failed" || resultStatus === "invalid_data") {
      toast({ type: "error", description: t("toastVerifyError") });
      setErrorKey("statusError");
      setStatus("error");
      const timer = setTimeout(() => {
        setDigits(emptyDigits());
        setStatus("idle");
      }, ERROR_RESET_MS);
      return () => clearTimeout(timer);
    }
  }, [verifyState, t, update, bonusAmount]);

  // React to resend results.
  useEffect(() => {
    if (resendState.status === lastResendStatus.current) {
      return;
    }
    lastResendStatus.current = resendState.status;

    if (resendState.status === "success") {
      toast({ type: "success", description: t("toastResent") });
      return;
    }
    if (resendState.status === "rate_limited") {
      setSeconds(resendState.cooldownSeconds ?? RESEND_SECONDS);
      toast({ type: "error", description: t("toastCooldown") });
      return;
    }
    if (
      resendState.status === "failed" ||
      resendState.status === "invalid_data"
    ) {
      toast({ type: "error", description: t("toastResendError") });
    }
  }, [resendState, t]);

  const handleResend = (): void => {
    if (seconds > 0) {
      return;
    }
    const payload = new FormData();
    payload.set("email", email);
    resendAction(payload);
    setSeconds(RESEND_SECONDS);
    setDigits(emptyDigits());
    setStatus("idle");
  };

  const goToBalance = (): void => {
    router.push("/account");
    router.refresh();
  };

  const isBusy = status === "verifying" || status === "ok" || isVerifying;
  const isComplete = digits.every((digit) => digit !== "");

  return (
    <div className={styles.page}>
      <nav className={styles.topnav}>
        <Link className={styles.back} href="/account">
          <ArrowLeftIcon aria-label={t("back")} />
          {t("back")}
        </Link>
        <span className={styles.crumb}>
          {t("crumbAccount")}
          <span className={styles.crumbSep}>/</span>
          <span className={styles.crumbActive}>{t("crumb")}</span>
        </span>
        <div className={styles.navSpacer} />
        {isDone ? (
          <span className={`${styles.pill} ${styles.pillDone}`}>
            {t("successPill")}
          </span>
        ) : (
          <span className={`${styles.pill} ${styles.pillWarn}`}>
            {t("pillUnverified")}
          </span>
        )}
      </nav>

      <div className={styles.stage}>
        {isDone ? (
          <div className={styles.card}>
            <span className={styles.check}>
              <CheckIcon />
            </span>
            <h1 className={styles.title}>
              {t("successTitleLead")}
              <em>{t("successTitleEmphasis")}</em>
            </h1>
            <p className={styles.lede}>
              {t("ledeDonePrefix")} <em>{email}</em>{" "}
              {bonusAmount === null
                ? t("ledeDoneNoBonus")
                : t("ledeDoneSuffix")}
            </p>
            {bonusAmount !== null && (
              <div className={styles.creditBurst}>
                <span className={styles.creditLabel}>
                  {t("successCreditLabel")}
                </span>
                <span className={styles.creditAmount}>
                  <span className={styles.creditPlus}>+</span>
                  {bonusAmount}
                </span>
              </div>
            )}
            {isConsentOffered && <ConsentCheckbox />}
            <div className={styles.actions}>
              <button
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={goToBalance}
                type="button"
              >
                {t("goToBalance")}
                <ArrowRightIcon />
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.card}>
            <span className={styles.eyebrow}>
              <span className={styles.eyebrowDot} />
              {t("eyebrow")}
            </span>
            <h1 className={styles.title}>
              {t("titleLead")}
              <em>{t("titleEmphasis")}</em>.
            </h1>
            <p className={styles.lede}>
              {bonusAmount === null ? t("ledeNoBonus") : t("lede")}
            </p>
            <span className={styles.sentTo}>
              <MailIcon />
              <b>{email}</b>
            </span>

            {bonusAmount !== null && (
              <div className={styles.reward}>
                <span className={styles.rewardGift}>
                  <GiftIcon />
                </span>
                <div className={styles.rewardText}>
                  <b>
                    {t("rewardTitlePrefix")}{" "}
                    <span className={styles.rewardAmount}>+{bonusAmount}</span>{" "}
                    {t("rewardTitleSuffix")}
                  </b>
                  <span>{t("rewardBody")}</span>
                </div>
              </div>
            )}

            <OtpInputs
              codeLength={CODE_LENGTH}
              digitLabel={(position) => t("digitLabel", { position })}
              digits={digits}
              disabled={isBusy}
              onComplete={submitCode}
              setDigits={setDigits}
              status={status}
            />

            <StatusLine errorMessage={t(errorKey)} status={status} t={t} />

            <div className={styles.resendRow}>
              <span>{t("resendQuestion")}</span>
              {seconds === 0 ? (
                <button
                  className={`${styles.resendBtn} ${styles.resendReady}`}
                  onClick={handleResend}
                  type="button"
                >
                  <RefreshIcon />
                  <u>{t("resendAction")}</u>
                </button>
              ) : (
                <span className={`${styles.resendBtn} ${styles.resendCooling}`}>
                  <RefreshIcon />
                  <span className={styles.resendTimer}>
                    {t("resendCountdown", { seconds })}
                  </span>
                </span>
              )}
            </div>

            <div className={styles.actions}>
              <button
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={!isComplete || isBusy}
                onClick={() => submitCode(digits.join(""))}
                type="button"
              >
                {isBusy ? (
                  <>
                    <span className={styles.btnSpinner} />
                    {t("submitting")}
                  </>
                ) : (
                  <>
                    {t("submit")}
                    <ArrowRightIcon />
                  </>
                )}
              </button>
              <Link
                className={`${styles.btn} ${styles.btnGhost}`}
                href="/legal/support"
              >
                {t("changeEmail")}
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

type StatusLineProps = {
  status: OtpStatus;
  errorMessage: string;
  t: ReturnType<typeof useTranslations>;
};

function StatusLine({ status, errorMessage, t }: StatusLineProps) {
  if (status === "verifying") {
    return (
      <div className={`${styles.otpStatus} ${styles.otpStatusIdle}`}>
        {t("statusVerifying")}
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className={`${styles.otpStatus} ${styles.otpStatusError}`}>
        <XIcon />
        {errorMessage}
      </div>
    );
  }
  if (status === "ok") {
    return (
      <div className={`${styles.otpStatus} ${styles.otpStatusOk}`}>
        <CheckIcon />
        {t("statusOk")}
      </div>
    );
  }
  return (
    <div className={`${styles.otpStatus} ${styles.otpStatusIdle}`}>
      {t("statusIdle")}
    </div>
  );
}
