"use client";

import { ArrowUp } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import { useDescribeMemoryError } from "./hooks/use-describe-memory-error";
import {
  countFactText,
  isSavableFactText,
  MAX_FACT_LENGTH,
  saysSomething,
} from "./model/fact-text";

type AddFactFormProps = {
  factCount: number;
  limit: number;
  onAdd: (text: string) => Promise<void>;
};

export function AddFactForm({ factCount, limit, onAdd }: AddFactFormProps) {
  const t = useTranslations("memory");
  const describeError = useDescribeMemoryError();
  const messageId = useId();
  const [text, setText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFull = factCount >= limit;
  const isTooLong = countFactText(text) > MAX_FACT_LENGTH;
  const canSend = !(isFull || isSaving) && isSavableFactText(text);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!canSend) {
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onAdd(text);
      setText("");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setIsSaving(false);
    }
  };
  const isWordless = text.trim() !== "" && !saysSomething(text);
  let message = error;
  if (isFull) {
    message = t("full", { count: factCount, limit });
  } else if (isTooLong) {
    message = t("tooLong", { limit: MAX_FACT_LENGTH });
  } else if (isWordless) {
    message = t("wordless");
  }

  return (
    // ym-hide-content: Webvisor must not record the fact being written
    <div className="ym-hide-content flex flex-col gap-2">
      {message ? (
        <p
          className={cn(
            "px-1 text-[13px] leading-normal",
            isFull ? "text-ink-2" : "text-danger-ink"
          )}
          id={messageId}
          role="alert"
        >
          {message}
        </p>
      ) : null}
      <form
        className="flex items-center gap-1.5 rounded-[20px] border border-rule bg-card py-1.5 pr-1.5 pl-4 shadow-[0_4px_16px_-8px_rgba(20,22,26,0.08),0_1px_2px_rgba(20,22,26,0.04)] focus-within:border-ink"
        onSubmit={submit}
      >
        <input
          aria-describedby={message ? messageId : undefined}
          aria-label={t("addLabel")}
          autoComplete="off"
          // ym-disable-keys: nor its keystrokes
          className="ym-disable-keys h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3 disabled:cursor-not-allowed md:h-10 [@media(pointer:coarse)]:h-11"
          data-memory-add
          disabled={isFull}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          placeholder={t("addLabel")}
          // Read-only, not disabled: the focus and the keyboard stay.
          readOnly={isSaving}
          type="text"
          value={text}
        />
        <button
          aria-label={t("addSend")}
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-full md:size-10 [@media(pointer:coarse)]:size-11",
            canSend ? "bg-ink text-white" : "bg-paper-2 text-ink-3"
          )}
          disabled={!canSend}
          type="submit"
        >
          <ArrowUp aria-hidden="true" className="size-[18px]" />
        </button>
      </form>
    </div>
  );
}
