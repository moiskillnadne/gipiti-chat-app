"use client";

import { Mail, MailCheck, TriangleAlert } from "lucide-react";
import { type ReactElement, useState } from "react";

import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { useTranslations } from "@/lib/i18n/translate";

import { postLinkAction } from "../_lib/link-actions-api";
import type { SubscribeState } from "../_lib/link-page-state";
import { BadLinkCard } from "./bad-link-card";
import { ConsentButton } from "./consent-button";
import { FadingState } from "./fading-state";
import { getLinkButtonClass } from "./link-button-class";
import { LinkCard } from "./link-card";

/** The question of the welcome letter: only the button subscribes. */
export function SubscribeView({
  initialState,
  email,
  fingerprint,
}: {
  initialState: SubscribeState;
  /** Masked. */
  email: string;
  fingerprint: string;
}): ReactElement {
  const t = useTranslations("emailPreferences.page");
  const [state, setState] = useState(initialState);
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [hasPressed, setHasPressed] = useState(false);

  const subscribe = async (): Promise<void> => {
    setIsSaving(true);
    setHasFailed(false);
    const result = await postLinkAction("subscribe", {
      fingerprint,
      textVersion: CONSENT_TEXT_VERSIONS.subscribe_page,
    });
    setIsSaving(false);
    if (result.kind === "failed") {
      setHasFailed(true);
      return;
    }
    // With the change of the card, never before: a failed press keeps focus.
    setHasPressed(true);
    setState(result.kind === "done" ? "subscribed" : "bad_link");
  };

  const renderState = (): ReactElement => {
    if (state === "question") {
      return (
        <LinkCard
          icon={Mail}
          text={t("question.text")}
          title={t("question.title")}
        >
          <ConsentButton
            hasFailed={hasFailed}
            isSaving={isSaving}
            label={t("question.action", { email })}
            onClick={subscribe}
            variant="ink"
          />
        </LinkCard>
      );
    }
    if (state === "subscribed") {
      return (
        <LinkCard
          icon={MailCheck}
          shouldFocusTitle={hasPressed}
          text={t("subscribed.text", { email })}
          title={t("subscribed.title")}
        >
          <a className={getLinkButtonClass("white")} href="/chat">
            {t("subscribed.action")}
          </a>
        </LinkCard>
      );
    }

    // The server could not read the account: a reload reads it again.
    if (state === "failed") {
      return (
        <LinkCard
          icon={TriangleAlert}
          isWarning
          text={t("saveFailed")}
          title={t("question.title")}
        >
          <button
            className={getLinkButtonClass("ink")}
            onClick={() => window.location.reload()}
            type="button"
          >
            {t("failed.action")}
          </button>
        </LinkCard>
      );
    }

    return <BadLinkCard shouldFocusTitle={hasPressed} />;
  };

  return <FadingState stateKey={state}>{renderState()}</FadingState>;
}
