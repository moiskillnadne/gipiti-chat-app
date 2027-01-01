"use client";

import { useRouter } from "next/navigation";
import { type SetStateAction, useRef, useState } from "react";
import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { signOutToLogin } from "@/components/sign-out-to-login";
import {
  type DeletionFieldErrors,
  describeDeletionFailure,
  endDeadSession,
  validateDeletion,
} from "../_lib/account-deletion";
import { useDeletionCode } from "./use-deletion-code";
import { useDeletionFacts } from "./use-deletion-facts";

/**
 * `ended`: an answer was lost and the session is over since. `unknown`: it was
 * lost and the server cannot be asked.
 */
export type DeletionOutcome = "deleted" | "ended" | "unknown";

/** State outlives a closed dialog: the letter's timer and a lost answer. */
export const useDeleteAccount = () => {
  const router = useRouter();
  const isResultUnknown = useRef(false);
  const [outcome, setOutcome] = useState<DeletionOutcome | null>(null);
  const onSessionLost = (): Promise<boolean> =>
    endDeadSession({
      isResultUnknown: isResultUnknown.current,
      showEnded: () => setOutcome("ended"),
      signOut: signOutToLogin,
    });
  const { facts, load, setForfeit, setHasPassword } = useDeletionFacts({
    onSessionLost,
  });
  const code = useDeletionCode({
    onPasswordRequired: setHasPassword,
    onSessionLost,
  });
  const [password, setPassword] = useState("");
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<DeletionFieldErrors>({});
  const [formErrorKey, setFormErrorKey] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const isRunning = useRef(false);

  const clearErrors = (): void => {
    setFieldErrors({});
    setFormErrorKey(null);
    code.clearError();
  };

  /** Asks whether the session is still alive, after a lost answer. */
  const checkOutcome = async (): Promise<void> => {
    try {
      await api.me.get();
      setOutcome(null);
      setFormErrorKey("account.security.deletion.lostAnswer");
    } catch (error) {
      setOutcome(
        getApiErrorCode(error) === "UNAUTHORIZED" ? "ended" : "unknown"
      );
    }
  };

  /** Answers the field the refusal belongs to, if any. */
  const showFailure = async (
    error: unknown
  ): Promise<keyof DeletionFieldErrors | null> => {
    const failure = describeDeletionFailure(error);

    if (failure.kind === "session_lost") {
      await onSessionLost();
    } else if (failure.kind === "result_unknown") {
      isResultUnknown.current = true;
      await checkOutcome();
    } else if (failure.kind === "balance_changed") {
      setForfeit(failure.current);
      setIsConfirmed(false);
      setFormErrorKey("account.security.deletion.balanceChanged");
      // The column beside the dialog shows the old balance and renewal.
      router.refresh();
      return "confirm";
    } else if (failure.kind === "field") {
      setFieldErrors({ [failure.field]: failure.messageKey });
      if (failure.field === "code") {
        code.clearDigits();
      }
      return failure.field;
    } else {
      setFormErrorKey(failure.messageKey);
      if (failure.mayHaveStoppedRenewal) {
        router.refresh();
      }
    }

    return null;
  };

  const run = async (request: () => Promise<void>): Promise<void> => {
    if (isRunning.current) {
      return;
    }
    isRunning.current = true;
    setIsPending(true);
    try {
      await request();
    } finally {
      isRunning.current = false;
      setIsPending(false);
    }
  };

  /** Answers the field that needs attention, if any. */
  const submit = async (): Promise<keyof DeletionFieldErrors | null> => {
    if (facts.status !== "ready") {
      return null;
    }
    const { hasPassword, forfeit } = facts;
    const typedCode = code.digits.join("");
    const errors = validateDeletion({
      hasPassword,
      password,
      code: typedCode,
      hasForfeit: forfeit !== null,
      isConfirmed,
    });
    clearErrors();
    setFieldErrors(errors);
    const invalid = Object.keys(errors)[0] as keyof DeletionFieldErrors;
    if (invalid) {
      return invalid;
    }

    let refused: keyof DeletionFieldErrors | null = null;
    await run(async () => {
      try {
        await api.me.deletion.create({
          ...(hasPassword ? { password } : { code: typedCode }),
          expectedForfeitMinor: forfeit?.amountMinor,
        });
        setPassword("");
        setOutcome("deleted");
      } catch (error) {
        refused = await showFailure(error);
      }
    });

    return refused;
  };

  return {
    facts,
    code,
    password,
    isConfirmed,
    fieldErrors,
    formErrorKey,
    outcome,
    isPending,
    submit,
    reload: load,
    requestCode: async (): Promise<void> => {
      clearErrors();
      await code.request();
    },
    showCodeBoxes: (): void => {
      clearErrors();
      code.showBoxes();
    },
    typeCode: (next: SetStateAction<string[]>): void => {
      code.setDigits(next);
      code.clearError();
      setFieldErrors((current) => ({ ...current, code: undefined }));
      setFormErrorKey(null);
    },
    recheck: (): Promise<void> => run(checkOutcome),
    changePassword: (value: string): void => {
      setPassword(value);
      setFieldErrors((current) => ({ ...current, password: undefined }));
      setFormErrorKey(null);
    },
    changeConfirmed: (value: boolean): void => {
      setIsConfirmed(value);
      setFieldErrors((current) => ({ ...current, confirm: undefined }));
    },
    /** What was typed or ticked does not outlive the dialog. */
    forget: (): void => {
      setPassword("");
      setIsConfirmed(false);
      code.reset();
      clearErrors();
    },
  };
};

export type DeleteAccountState = ReturnType<typeof useDeleteAccount>;
