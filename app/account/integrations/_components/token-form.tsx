"use client";

import { type RefObject, useId } from "react";

import {
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

type TokenFormProps = {
  serviceName: string;
  token: string;
  isPending: boolean;
  isRefused: boolean;
  inputRef: RefObject<HTMLInputElement>;
  /** A key of `integrations.token`, for a service with its own note. */
  noteKey?: string;
  onChange: (token: string) => void;
  onSubmit: () => void;
};

export function TokenForm({
  serviceName,
  token,
  isPending,
  isRefused,
  inputRef,
  noteKey = "note",
  onChange,
  onSubmit,
}: TokenFormProps) {
  const t = useTranslations("integrations.token");
  const tButtons = useTranslations("common.buttons");
  const fieldId = useId();
  const errorId = useId();

  // Webvisor records page text and keystrokes: neither may see a token.
  return (
    <div className="ym-hide-content">
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label className="font-medium text-sm" htmlFor={fieldId}>
            {t("label")}
          </label>
          {/*
            Not `type="password"`: a browser would fill the account's password
            here, or offer to save the token over it. Masked by CSS instead.
          */}
          <Input
            aria-describedby={isRefused ? errorId : undefined}
            aria-invalid={isRefused}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className="ym-disable-keys text-base [-webkit-text-security:disc] sm:text-sm"
            data-1p-ignore
            data-bwignore
            data-form-type="other"
            data-lpignore="true"
            id={fieldId}
            name="integration-access-code"
            onChange={(event) => onChange(event.target.value)}
            // Not `disabled`: the focus stays in the field.
            readOnly={isPending}
            ref={inputRef}
            spellCheck={false}
            type="text"
            value={token}
          />
          {isRefused ? (
            <p className="text-danger-ink text-sm" id={errorId} role="alert">
              {t("refused")}
            </p>
          ) : null}
        </div>
        <p className="text-[13px] text-ink-3 leading-[1.45]">
          {t(noteKey, { name: serviceName })}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="min-h-11"
            disabled={isPending}
            type="button"
          >
            {tButtons("cancel")}
          </AlertDialogCancel>
          <button
            aria-disabled={isPending}
            className={cn(
              buttonVariants(),
              "min-h-11 aria-disabled:cursor-progress aria-disabled:opacity-50"
            )}
            disabled={token.trim() === ""}
            type="submit"
          >
            {isPending ? t("checking") : t("submit")}
          </button>
        </AlertDialogFooter>
      </form>
    </div>
  );
}
