"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, X } from "lucide-react";
import { type ReactElement, type Ref, useCallback, useRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import type { ConsentBannerControls } from "./use-consent-banner";

const ACTION_CLASS =
  "inline-flex min-h-11 max-w-full items-center text-left font-medium text-[15px] text-ink underline decoration-rule-strong underline-offset-[3px] [overflow-wrap:anywhere] hover:decoration-ink aria-disabled:no-underline";
const TITLE_CLASS = "font-medium text-[15px] leading-[1.45] outline-none";
const TEXT_CLASS = "mt-0.5 text-[13px] text-ink-2 leading-[1.45]";

type ConsentBannerProps = Pick<
  ConsentBannerControls,
  "phase" | "email" | "accept" | "close"
>;

function Question({
  phase,
  email,
  accept,
  titleRef,
}: Omit<ConsentBannerProps, "close"> & {
  titleRef: Ref<HTMLParagraphElement>;
}): ReactElement {
  const t = useTranslations("emailPreferences.banner");
  const isSaving = phase === "saving";

  return (
    <>
      <p className={`${TITLE_CLASS} text-ink`} ref={titleRef} tabIndex={-1}>
        {t("title")}
      </p>
      <p className={TEXT_CLASS}>{t("description")}</p>
      <button
        aria-disabled={isSaving}
        className={ACTION_CLASS}
        onClick={isSaving ? undefined : accept}
        type="button"
      >
        {isSaving ? t("saving") : t("action", { email })}
      </button>
    </>
  );
}

function Done({
  email,
  titleRef,
}: {
  email: string;
  titleRef: Ref<HTMLSpanElement>;
}): ReactElement {
  const t = useTranslations("emailPreferences.banner");

  return (
    <output className="flex gap-2">
      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success-ink" />
      <span className="min-w-0">
        <span
          className={`${TITLE_CLASS} block text-ink [overflow-wrap:anywhere]`}
          ref={titleRef}
          tabIndex={-1}
        >
          {t("doneTitle", { email })}
        </span>
        <span className={`${TEXT_CLASS} block`}>{t("doneNote")}</span>
      </span>
    </output>
  );
}

function Failed({
  accept,
  titleRef,
}: {
  accept: () => void;
  titleRef: Ref<HTMLParagraphElement>;
}): ReactElement {
  const t = useTranslations("emailPreferences.banner");

  return (
    <>
      <p
        className={`${TITLE_CLASS} text-danger-ink`}
        ref={titleRef}
        role="alert"
        tabIndex={-1}
      >
        {t("errorTitle")}
      </p>
      <p className={TEXT_CLASS}>{t("errorText")}</p>
      <button className={ACTION_CLASS} onClick={accept} type="button">
        {t("retry")}
      </button>
    </>
  );
}

/**
 * The question about the letters, joined to the top edge of the composer as the
 * spend banner is. What is shown and when lives in `useConsentBanner`.
 */
export function ConsentBanner({
  phase,
  email,
  accept,
  close,
}: ConsentBannerProps): ReactElement {
  const t = useTranslations("emailPreferences.banner");
  const view = phase === "saving" ? "question" : phase;
  const bannerRef = useRef<HTMLDivElement>(null);
  const hasPressedRef = useRef(false);

  const press = (): void => {
    hasPressedRef.current = true;
    accept();
  };
  // The pressed button leaves with its text: the focus goes to the new title,
  // which opens no keyboard, unless the person has moved on meanwhile.
  const focusNewTitle = useCallback((title: HTMLElement | null): void => {
    const focused = document.activeElement;
    const isFocusFree =
      focused === document.body || bannerRef.current?.contains(focused);
    if (title && hasPressedRef.current && isFocusFree) {
      title.focus();
    }
  }, []);

  return (
    <div
      className="flex items-start gap-1 rounded-t-[26px] border border-rule border-b-0 bg-paper-2 py-2 pr-1 pl-4 md:rounded-t-[20px]"
      data-testid="email-consent-banner"
      ref={bannerRef}
    >
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          animate={{ opacity: 1, transition: { duration: 0.2 } }}
          className="min-w-0 flex-1 py-1.5"
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          initial={{ opacity: 0 }}
          key={view}
        >
          {view === "question" && (
            <Question
              accept={press}
              email={email}
              phase={phase}
              titleRef={focusNewTitle}
            />
          )}
          {view === "done" && <Done email={email} titleRef={focusNewTitle} />}
          {view === "error" && (
            <Failed accept={press} titleRef={focusNewTitle} />
          )}
        </motion.div>
      </AnimatePresence>
      <button
        aria-label={t("close")}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-3 transition-colors duration-fast ease-canon hover:bg-paper-3 hover:text-ink"
        onClick={close}
        type="button"
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
