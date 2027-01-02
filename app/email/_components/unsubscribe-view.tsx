"use client";

import { Mail, MailCheck, MailX, TriangleAlert } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useState } from "react";

import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { useTranslations } from "@/lib/i18n/translate";

import { postLinkAction } from "../_lib/link-actions-api";
import type { UnsubscribeState } from "../_lib/link-page-state";
import { BadLinkCard } from "./bad-link-card";
import { ConsentButton } from "./consent-button";
import { FadingState } from "./fading-state";
import { getLinkButtonClass } from "./link-button-class";
import { LinkCard } from "./link-card";

const CHAT_PATH = "/chat";

/** The states of the page behind "Отписаться"; it unsubscribes once loaded. */
export function UnsubscribeView({
  initialState,
  initialEmail,
  initialCanResubscribe,
  fingerprint,
}: {
  initialState: UnsubscribeState;
  /** Masked; empty when the server could not read it. */
  initialEmail: string;
  initialCanResubscribe: boolean;
  fingerprint: string;
}): ReactElement {
  const t = useTranslations("emailPreferences.page");
  const [state, setState] = useState(initialState);
  const [email, setEmail] = useState(initialEmail);
  const [canResubscribe, setCanResubscribe] = useState(initialCanResubscribe);
  const [isSaving, setIsSaving] = useState(false);
  const [hasSaveFailed, setHasSaveFailed] = useState(false);

  /**
   * Set when a press changes the card, never before: the new title takes the
   * focus, and a button that only failed keeps it.
   */
  const [hasPressed, setHasPressed] = useState(false);

  const unsubscribe = useCallback(
    async (isAutomatic: boolean): Promise<void> => {
      setState("unsubscribing");
      const result = await postLinkAction("unsubscribe", {
        fingerprint,
        isAutomatic,
      });
      if (result.kind === "done") {
        setEmail(result.maskedEmail);
        setCanResubscribe(result.canResubscribe === true);
        setState(result.isSubscribed ? "resubscribed" : "unsubscribed");
        return;
      }
      setState(result.kind);
    },
    [fingerprint]
  );

  // The GET of the page changes nothing; the POST leaves once it has loaded.
  // A repeat writes nothing: React's development double run, or a page the
  // browser brought back after the link was already acted on.
  useEffect(() => {
    if (initialState === "unsubscribing") {
      unsubscribe(true);
    }
  }, [initialState, unsubscribe]);

  const retry = (): void => {
    setHasPressed(true);
    unsubscribe(false);
  };

  const resubscribe = async (): Promise<void> => {
    setIsSaving(true);
    setHasSaveFailed(false);
    const result = await postLinkAction("resubscribe", {
      fingerprint,
      textVersion: CONSENT_TEXT_VERSIONS.resubscribe,
    });
    setIsSaving(false);
    if (result.kind === "failed") {
      setHasSaveFailed(true);
      return;
    }
    setHasPressed(true);
    setState(result.kind === "done" ? "resubscribed" : "bad_link");
  };

  const renderState = (): ReactElement => {
    switch (state) {
      case "unsubscribing":
        return (
          <div data-js-only>
            <LinkCard
              icon={Mail}
              shouldFocusTitle={hasPressed}
              text={t("unsubscribing.text")}
              title={t("unsubscribing.title")}
            />
          </div>
        );
      case "unsubscribed":
        return (
          <LinkCard
            icon={MailX}
            shouldFocusTitle={hasPressed}
            text={t("unsubscribed.text", { email })}
            title={t("unsubscribed.title")}
          >
            {canResubscribe && (
              <div className="flex flex-col" data-js-only>
                <p className="mb-2 text-base text-ink-2">
                  {t("unsubscribed.question")}
                </p>
                <ConsentButton
                  hasFailed={hasSaveFailed}
                  isSaving={isSaving}
                  label={t("unsubscribed.action")}
                  onClick={resubscribe}
                  variant="white"
                />
              </div>
            )}
          </LinkCard>
        );
      case "resubscribed":
        return (
          <LinkCard
            icon={MailCheck}
            shouldFocusTitle={hasPressed}
            text={t("resubscribed.text", { email })}
            title={t("resubscribed.title")}
          >
            <a className={getLinkButtonClass("white")} href={CHAT_PATH}>
              {t("resubscribed.action")}
            </a>
          </LinkCard>
        );
      case "failed":
        return (
          <LinkCard
            icon={TriangleAlert}
            isWarning
            shouldFocusTitle={hasPressed}
            text={t("failed.text")}
            title={t("failed.title")}
          >
            <button
              className={getLinkButtonClass("ink")}
              onClick={retry}
              type="button"
            >
              {t("failed.action")}
            </button>
            <p className="mt-3 text-ink-3 text-sm leading-[1.45]">
              {t("failed.help")}
            </p>
          </LinkCard>
        );
      default:
        return <BadLinkCard shouldFocusTitle={hasPressed} />;
    }
  };

  return <FadingState stateKey={state}>{renderState()}</FadingState>;
}
