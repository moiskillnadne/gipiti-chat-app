"use client";

import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
} from "react";

import { ResponsiveDialog } from "@/components/projects/sheets/responsive-dialog";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { buildActionClass } from "../../_components/access-links";
import { hasCodeStep } from "../_lib/deletion-letter";
import { DeleteAccountProof } from "./delete-account-proof";
import { DeleteAccountWarning } from "./delete-account-warning";
import type { DeleteAccountState } from "./use-delete-account";

const FIELD_SELECTORS = {
  confirm: "input[name=confirm]",
  password: "input[name=currentPassword]",
  code: "[data-code-field] input",
} as const;

/** The last press before the loss; the shape is the other buttons' own. */
const DANGER_CLASS =
  "border-danger-ink bg-danger-ink text-white hover:bg-danger-ink/90";
const FOOTER_CLASS =
  "min-h-12 flex-1 aria-disabled:cursor-progress aria-disabled:opacity-50 md:min-h-11 md:flex-none";

/** The words of the one button, by where the dialog is. */
const toSubmitLabelKey = ({ facts, code, outcome }: DeleteAccountState) => {
  if (outcome) {
    return outcome === "unknown" ? "checkAgain" : "toLogin";
  }
  if (facts.status === "failed") {
    return "retry";
  }
  if (
    facts.status === "ready" &&
    !facts.hasPassword &&
    !hasCodeStep(code.letter)
  ) {
    return "getCode";
  }

  return "submit";
};

export function DeleteAccountDialog({
  email,
  minorUnits,
  state,
  returnFocusRef,
  onClose,
}: {
  email: string;
  minorUnits: number;
  state: DeleteAccountState;
  returnFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const t = useTranslations("account.security.deletion");
  const tRoot = useTranslations();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const { facts, outcome, isPending } = state;
  const isOver = outcome === "deleted" || outcome === "ended";
  const errorKey = state.code.errorKey ?? state.formErrorKey;
  // With an outcome to show, what is still loading holds nothing up.
  const isLoading = !outcome && facts.status === "loading";
  const isBusy = isPending || state.code.isSending || isLoading;
  const labelKey = toSubmitLabelKey(state);
  const hasCodeField =
    !outcome &&
    facts.status === "ready" &&
    !facts.hasPassword &&
    hasCodeStep(state.code.letter);
  const { resendAt } = state.code;

  const focusCode = useCallback((): void => {
    formRef.current
      ?.querySelector<HTMLInputElement>(FIELD_SELECTORS.code)
      ?.focus();
  }, []);

  // Whenever the boxes appear: what was pressed for them is gone by then.
  useEffect(() => {
    if (hasCodeField) {
      focusCode();
    }
  }, [hasCodeField, focusCode]);

  // After another letter, whose link is gone too. A failed send sets 0 and
  // leaves the link, and the focus on it.
  useEffect(() => {
    if (resendAt) {
      focusCode();
    }
  }, [resendAt, focusCode]);

  const close = (): void => {
    // Closing mid-request would lose the answer.
    if (isPending) {
      return;
    }
    // There is no session to stay with.
    if (isOver) {
      signOutToLogin();
      return;
    }
    state.forget();
    onClose();
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (isBusy) {
      return;
    }
    if (isOver) {
      await signOutToLogin();
    } else if (outcome === "unknown") {
      await state.recheck();
    } else if (facts.status === "failed") {
      await state.reload();
    } else if (labelKey === "getCode") {
      await state.requestCode();
    } else {
      const invalid = await state.submit();
      if (invalid) {
        formRef.current
          ?.querySelector<HTMLInputElement>(FIELD_SELECTORS[invalid])
          ?.focus();
      }
    }
  };

  return (
    <ResponsiveDialog
      footer={
        <button
          aria-disabled={isBusy}
          className={cn(
            buildActionClass(true),
            labelKey === "submit" && DANGER_CLASS,
            FOOTER_CLASS
          )}
          form={formId}
          type="submit"
        >
          {isPending && labelKey === "submit" ? t("submitting") : t(labelKey)}
        </button>
      }
      isLocked={isPending}
      onClose={close}
      returnFocusRef={returnFocusRef}
      title={t(isOver ? `${outcome}Title` : "title")}
    >
      <form
        className="flex flex-col gap-3 pb-1"
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        ref={formRef}
      >
        {outcome && (
          <output className="block text-[15px]">{t(`${outcome}Text`)}</output>
        )}
        {!outcome && facts.status === "loading" && (
          <output className="block text-[15px] text-ink-3">
            {t("loading")}
          </output>
        )}
        {!outcome && facts.status === "failed" && (
          <p className="text-danger-ink text-sm" role="alert">
            {t("loadFailed")}
          </p>
        )}
        {!outcome && facts.status === "ready" && (
          <>
            <DeleteAccountWarning
              errorKey={state.fieldErrors.confirm}
              forfeit={facts.forfeit}
              isConfirmed={state.isConfirmed}
              minorUnits={minorUnits}
              onConfirmedChange={state.changeConfirmed}
            />
            <DeleteAccountProof
              email={email}
              hasPassword={facts.hasPassword}
              state={state}
            />
            {errorKey && (
              <p className="text-danger-ink text-sm" role="alert">
                {tRoot(errorKey)}
              </p>
            )}
          </>
        )}
      </form>
    </ResponsiveDialog>
  );
}
