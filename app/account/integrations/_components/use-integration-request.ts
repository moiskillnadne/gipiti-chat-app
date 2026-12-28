"use client";

import { type FormEvent, type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";

import { track } from "@/client/shared/analytics/analytics";
import {
  getApiErrorCode,
  getApiErrorMessageKey,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { useTranslations } from "@/lib/i18n/translate";

export type IntegrationRequestForm = {
  value: string;
  setValue: (value: string) => void;
  /** The name that was recorded; null while the form is shown. */
  sentName: string | null;
  isPending: boolean;
  canSubmit: boolean;
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  startAnother: () => void;
  inputRef: RefObject<HTMLInputElement>;
  againRef: RefObject<HTMLButtonElement>;
};

/** Whether focus is in the row, or was dropped by a button that got disabled. */
const holdsFocus = (field: HTMLInputElement | null): boolean =>
  document.activeElement === document.body ||
  Boolean(field?.form?.contains(document.activeElement));

export const useIntegrationRequest = (): IntegrationRequestForm => {
  const t = useTranslations("integrations");
  const tErrors = useTranslations("errors");
  const [value, setValue] = useState("");
  const [sentName, setSentName] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const name = value.replace(/\s+/g, " ").trim();
  const canSubmit = name !== "" && !isPending;

  const showError = (error: unknown): void => {
    const code = getApiErrorCode(error);
    // The limit is for a day: "wait a little" would be wrong.
    if (code === "TOO_MANY_REQUESTS") {
      toast.error(t("request.tooMany"));
      return;
    }
    if (code === "BAD_REQUEST") {
      toast.error(t("request.invalid"));
      return;
    }
    const key = getApiErrorMessageKey(error);
    if (key) {
      toast.error(tErrors(key));
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    setIsPending(true);
    try {
      await api.me.integrations.request({ serviceName: value });
      // No props: what the user typed goes nowhere but to our table.
      track("integration_requested", {});
      const shouldMoveFocus = holdsFocus(inputRef.current);
      flushSync(() => {
        setSentName(name);
        setValue("");
      });
      if (shouldMoveFocus) {
        againRef.current?.focus();
      }
    } catch (error) {
      showError(error);
      // The disabled button dropped the focus; the text waits in the field.
      if (holdsFocus(inputRef.current)) {
        inputRef.current?.focus();
      }
    } finally {
      setIsPending(false);
    }
  };

  const startAnother = (): void => {
    // Rendered at once, so that a phone opens its keyboard within the press.
    flushSync(() => setSentName(null));
    inputRef.current?.focus();
  };

  return {
    value,
    setValue,
    sentName,
    isPending,
    canSubmit,
    submit,
    startAnother,
    inputRef,
    againRef,
  };
};
