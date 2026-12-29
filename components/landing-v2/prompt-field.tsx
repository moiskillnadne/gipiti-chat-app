"use client";

import { Plus } from "lucide-react";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import {
  LANDING_DRAFT_MAX_LENGTH,
  saveLandingDraft,
} from "@/lib/chat/landing-draft";
import { landingV2Hero } from "@/lib/marketing/landing-v2-content";

import styles from "./hero.module.css";
import { usePrompt } from "./prompt-context";
import shared from "./shared.module.css";

/** Makes `modelId` the model of the chat the visitor is about to open. */
const pickChatModel = async (modelId: string): Promise<void> => {
  try {
    // Loaded on the click: the module brings the whole model registry.
    const { writeChatModelCookie } = await import("@/lib/chat/model-cookies");
    writeChatModelCookie(modelId);
  } catch (error) {
    // The chat then opens on its usual model.
    console.error("[landing-v2] Could not pick the chat model", error);
  }
};

type PromptFieldProps = {
  /** The models the chat's picker offers, decided on the server. */
  offeredModelIds: readonly string[];
};

export const PromptField = ({
  offeredModelIds,
}: PromptFieldProps): ReactElement => {
  const { model, fieldRef, stopTyping, readText } = usePrompt();

  const keepPrompt = (): void => {
    const text = readText();
    saveLandingDraft({ text, modelId: model.id });
    if (text.trim() && offeredModelIds.includes(model.id)) {
      pickChatModel(model.id);
    }
  };

  // Kept on every keystroke, so that the text survives any way out of the page,
  // «Войти» included. An untouched example is kept only by the buttons below.
  const keepTypedPrompt = (): void => {
    stopTyping();
    keepPrompt();
  };

  return (
    <div className={styles.field}>
      <textarea
        aria-label={landingV2Hero.fieldLabel}
        maxLength={LANDING_DRAFT_MAX_LENGTH}
        onFocus={stopTyping}
        onInput={keepTypedPrompt}
        placeholder={landingV2Hero.placeholder}
        ref={fieldRef}
      />
      <div className={styles.fieldBar}>
        <TrackedLink
          aria-label={landingV2Hero.attach}
          className={styles.round}
          href="/register"
          onClick={keepPrompt}
          placement="landing_hero"
          prefetch={false}
        >
          <Plus aria-hidden="true" size={20} />
        </TrackedLink>
        <span className={styles.chip}>
          <i aria-hidden="true" />
          {model.name}
        </span>
        <TrackedLink
          className={`${shared.button} ${shared.accent} ${styles.submit}`}
          href="/register"
          onClick={keepPrompt}
          placement="landing_hero"
          prefetch={false}
        >
          {landingV2Hero.submit}
        </TrackedLink>
      </div>
    </div>
  );
};
