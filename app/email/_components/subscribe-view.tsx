"use client";

import { Mail, MailCheck } from "lucide-react";
import Link from "next/link";
import { type ReactElement, useState } from "react";

import { CONSENT_TEXT_VERSIONS } from "@/lib/email-preferences/consent-text";
import { useTranslations } from "@/lib/i18n/translate";

import { postLinkAction } from "../_lib/link-actions-api";
import type { SubscribeState } from "../_lib/link-page-state";
import { BadLinkCard } from "./bad-link-card";
import { ConsentButton } from "./consent-button";
import { FadingState } from "./fading-state";
import { getLinkButtonClass, LinkCard } from "./link-card";

/** The question of the welcome letter: only the button subscribes. */
export function SubscribeView({
  initialState,
  email,
}: {
  initialState: SubscribeState;
  /** Masked. */
  email: string;
}): ReactElement {
  const t = useTranslations("emailPreferences.page");
  const [state, setState] = useState(initialState);
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  const subscribe = async (): Promise<void> => {
    setIsSaving(true);
    setHasFailed(false);
    const result = await postLinkAction(
      "subscribe",
      CONSENT_TEXT_VERSIONS.subscribe_page
    );
    setIsSaving(false);
    if (result.kind === "done") {
      setState("subscribed");
    } else if (result.kind === "bad_link") {
      setState("bad_link");
    } else {
      setHasFailed(true);
    }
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
          text={t("subscribed.text", { email })}
          title={t("subscribed.title")}
        >
          <Link className={getLinkButtonClass("white")} href="/chat">
            {t("subscribed.action")}
          </Link>
        </LinkCard>
      );
    }

    return <BadLinkCard />;
  };

  return <FadingState stateKey={state}>{renderState()}</FadingState>;
}
