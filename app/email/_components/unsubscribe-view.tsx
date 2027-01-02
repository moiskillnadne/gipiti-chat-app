"use client";

import { Mail, MailCheck, MailX, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { type ReactElement, useCallback, useEffect, useState } from "react";

import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { useTranslations } from "@/lib/i18n/translate";

import { postLinkAction } from "../_lib/link-actions-api";
import type { UnsubscribeState } from "../_lib/link-page-state";
import { BadLinkCard } from "./bad-link-card";
import { ConsentButton } from "./consent-button";
import { FadingState } from "./fading-state";
import { getLinkButtonClass, LinkCard } from "./link-card";

const CHAT_PATH = "/chat";

/** The states of the page behind "Отписаться"; it unsubscribes once loaded. */
export function UnsubscribeView({
  initialState,
  initialEmail,
  initialCanResubscribe,
}: {
  initialState: UnsubscribeState;
  /** Masked; empty when the server could not read it. */
  initialEmail: string;
  initialCanResubscribe: boolean;
}): ReactElement {
  const t = useTranslations("emailPreferences.page");
  const [state, setState] = useState(initialState);
  const [email, setEmail] = useState(initialEmail);
  const [canResubscribe, setCanResubscribe] = useState(initialCanResubscribe);
  const [isSaving, setIsSaving] = useState(false);
  const [hasSaveFailed, setHasSaveFailed] = useState(false);

  const unsubscribe = useCallback(async (): Promise<void> => {
    setState("unsubscribing");
    const result = await postLinkAction("unsubscribe");
    if (result.kind === "done") {
      setEmail(result.maskedEmail);
      setCanResubscribe(result.canResubscribe === true);
      setState("unsubscribed");
      return;
    }
    setState(result.kind);
  }, []);

  // The GET of the page changes nothing; the POST leaves once it has loaded.
  // A repeat, as in React's development double run, changes nothing either.
  useEffect(() => {
    if (initialState === "unsubscribing") {
      unsubscribe();
    }
  }, [initialState, unsubscribe]);

  const resubscribe = async (): Promise<void> => {
    setIsSaving(true);
    setHasSaveFailed(false);
    const result = await postLinkAction(
      "resubscribe",
      CONSENT_TEXT_VERSIONS.resubscribe
    );
    setIsSaving(false);
    if (result.kind === "done") {
      setState("resubscribed");
    } else if (result.kind === "bad_link") {
      setState("bad_link");
    } else {
      setHasSaveFailed(true);
    }
  };

  const renderState = (): ReactElement => {
    switch (state) {
      case "unsubscribing":
        return (
          <div data-js-only>
            <LinkCard
              icon={Mail}
              text={t("unsubscribing.text")}
              title={t("unsubscribing.title")}
            />
          </div>
        );
      case "unsubscribed":
        return (
          <LinkCard
            icon={MailX}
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
            text={t("resubscribed.text", { email })}
            title={t("resubscribed.title")}
          >
            <Link className={getLinkButtonClass("white")} href={CHAT_PATH}>
              {t("resubscribed.action")}
            </Link>
          </LinkCard>
        );
      case "failed":
        return (
          <LinkCard
            icon={TriangleAlert}
            isWarning
            text={t("failed.text")}
            title={t("failed.title")}
          >
            <button
              className={getLinkButtonClass("ink")}
              onClick={unsubscribe}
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
        return <BadLinkCard />;
    }
  };

  return <FadingState stateKey={state}>{renderState()}</FadingState>;
}
