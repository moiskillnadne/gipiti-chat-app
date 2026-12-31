import { type FormEvent, useEffect, useRef, useState } from "react";

import {
  resendSignInCode,
  submitExternalSignInCode,
} from "@/app/(auth)/external-sign-in-actions";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import {
  CODE_LENGTH,
  type CodeError,
  readCodeResult,
  readSendResult,
} from "./code-step-logic";
import { leaveToLogin } from "./leave-to-login";
import type { SignInStepData } from "./load-step-for-page";
import { useCountdown } from "./use-countdown";

export type CodeStepInput = {
  provider: ExternalProviderId;
  needsWipeWarning: boolean;
  /** Why the attempt has no code to enter; null while it has one. */
  codeProblem: Extract<SignInStepData, { status: "code" }>["codeProblem"];
  resendInSeconds: number;
  canResend: boolean;
  onConfirmNeeded: () => void;
};

/** Errors that are about the digits in the field. */
const ERRORS_OF_THE_CODE: readonly CodeError[] = [
  "wrong",
  "expired",
  "tooManyAttempts",
];

const ERRORS_OF_A_PROBLEM = {
  not_sent: "sendFailed",
  expired: "expired",
  too_many_attempts: "tooManyAttempts",
} as const;

/** What the page opens with, also after a reload. */
const toInitialError = ({
  codeProblem,
  canResend,
}: CodeStepInput): CodeError | null => {
  if (!codeProblem) {
    return null;
  }

  // Without a letter left there is no new code to ask for.
  return canResend ? ERRORS_OF_A_PROBLEM[codeProblem] : "tooManyLetters";
};

/** The state of the code page: one request at a time, one auto-submit. */
export const useCodeStep = (input: CodeStepInput) => {
  const { provider, needsWipeWarning, onConfirmNeeded } = input;
  const [code, setCode] = useState("");
  const [error, setError] = useState(() => toInitialError(input));
  // What the request in flight is, for the button that says so.
  const [busy, setBusy] = useState<"checking" | "resending" | null>(null);
  const [isAccepted, setIsAccepted] = useState(false);
  const [canResend, setCanResend] = useState(input.canResend);
  const [seconds, restartCountdown] = useCountdown(input.resendInSeconds);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // State updates too late to stop a second press.
  const isLocked = useRef(false);
  const hasAutoSubmitted = useRef(false);

  const isCodeRejected = error !== null && ERRORS_OF_THE_CODE.includes(error);

  const run = async (
    kind: "checking" | "resending",
    work: () => Promise<boolean>
  ): Promise<void> => {
    if (isLocked.current) {
      return;
    }
    isLocked.current = true;
    setBusy(kind);
    let isDone = false;
    try {
      isDone = await work();
    } catch {
      // The request never reached an answer; the page stays usable.
      setError("failed");
    }
    // A finished sign-in stays locked while the next page loads.
    if (!isDone) {
      isLocked.current = false;
      setBusy(null);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (code.length < CODE_LENGTH) {
      return;
    }
    run("checking", async () => {
      setError(null);
      const outcome = readCodeResult(
        await submitExternalSignInCode({
          code,
          isWipeAcknowledged: needsWipeWarning,
        })
      );
      if (outcome.kind === "accepted") {
        setIsAccepted(true);
        window.location.assign(outcome.redirectTo);
        return true;
      }
      if (outcome.kind === "return") {
        window.location.assign(outcome.redirectTo);
        return true;
      }
      if (outcome.kind === "leave") {
        leaveToLogin(outcome.code, provider);
        return true;
      }
      if (outcome.kind === "confirm") {
        onConfirmNeeded();
        return true;
      }
      setError(outcome.error);
      // Typing again replaces the refused digits.
      inputRef.current?.focus();
      inputRef.current?.select();
      return false;
    });
  };

  const resend = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    run("resending", async () => {
      const outcome = readSendResult(await resendSignInCode());
      if (outcome.kind === "return") {
        window.location.assign(outcome.redirectTo);
        return true;
      }
      if (outcome.kind === "leave") {
        leaveToLogin(outcome.code, provider);
        return true;
      }
      if (outcome.kind === "sent" || outcome.kind === "wait") {
        restartCountdown(outcome.resendInSeconds);
      }
      if (outcome.kind === "sent") {
        setError(null);
        setCode("");
        hasAutoSubmitted.current = false;
      }
      if (outcome.kind === "error") {
        setError(outcome.error);
        setCanResend(outcome.error !== "tooManyLetters");
      }
      // The button that was pressed gives way to the timer.
      inputRef.current?.focus();
      return false;
    });
  };

  useEffect(() => {
    if (code.length === CODE_LENGTH && !hasAutoSubmitted.current) {
      hasAutoSubmitted.current = true;
      formRef.current?.requestSubmit();
    }
  }, [code]);

  const changeCode = (next: string): void => {
    setCode(next);
    if (next !== code && isCodeRejected) {
      setError(null);
    }
  };

  return {
    code,
    changeCode,
    error,
    busy,
    isAccepted,
    isCodeRejected,
    canResend,
    seconds,
    inputRef,
    formRef,
    submit,
    resend,
  };
};
