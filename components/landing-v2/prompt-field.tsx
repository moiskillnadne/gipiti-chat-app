"use client";

import { Plus } from "lucide-react";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import shared from "@/components/site-v2/shared.module.css";
import { LANDING_DRAFT_MAX_LENGTH } from "@/lib/chat/landing-draft";
import { landingV2Hero } from "@/lib/marketing/landing-v2-content";
import styles from "./hero.module.css";
import { usePrompt } from "./prompt-context";

export const PromptField = (): ReactElement => {
  const {
    modelName,
    fieldRef,
    handleFocus,
    handleInput,
    keepForSignUp,
    submit,
  } = usePrompt();

  return (
    // ym-hide-content: Webvisor must not record what the visitor types
    <div className={`ym-hide-content ${styles.field}`}>
      {/* ym-disable-keys: nor the keystrokes */}
      <textarea
        aria-label={landingV2Hero.fieldLabel}
        autoComplete="off"
        className="ym-disable-keys"
        maxLength={LANDING_DRAFT_MAX_LENGTH}
        onFocus={handleFocus}
        onInput={handleInput}
        placeholder={landingV2Hero.placeholder}
        ref={fieldRef}
      />
      <div className={styles.fieldBar}>
        <TrackedLink
          aria-label={landingV2Hero.attach}
          className={styles.round}
          href="/register"
          onClick={keepForSignUp}
          placement="landing_hero"
          prefetch={false}
        >
          <Plus aria-hidden="true" size={20} />
        </TrackedLink>
        {modelName && (
          <span className={styles.chip}>
            <i aria-hidden="true" />
            {modelName}
          </span>
        )}
        <TrackedLink
          className={`${shared.button} ${shared.accent} ${styles.submit}`}
          href="/register"
          onClick={submit}
          placement="landing_hero"
          prefetch={false}
        >
          {landingV2Hero.submit}
        </TrackedLink>
      </div>
    </div>
  );
};
