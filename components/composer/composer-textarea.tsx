"use client";

import { motion } from "framer-motion";
import type { ChangeEvent, RefObject } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { PromptInputTextarea } from "../elements/prompt-input";
import type { ComposerMotion } from "./composer-motion";
import { VoiceLiveText } from "./voice/voice-live-text";
import type { VoiceTextSegments } from "./voice/voice-text-merge";
import {
  COMPOSER_TEXTAREA_MAX_HEIGHT,
  COMPOSER_TEXTAREA_MIN_HEIGHT,
  COMPOSER_TEXTAREA_TYPOGRAPHY,
} from "./voice/voice-textarea";

type ComposerTextareaProps = {
  textareaRef: RefObject<HTMLTextAreaElement>;
  value: string;
  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  /** Set while dictating: the live text is drawn over the textarea. */
  liveSegments: VoiceTextSegments | null;
  isLive: boolean;
  isReadOnly: boolean;
  isKeyboardSubmitDisabled: boolean;
  /** See `ComposerFrame`: what moves when the field grows. */
  motion: ComposerMotion;
  /** Set while the field shrinks: the text passes under «+». */
  isClosing: boolean;
};

export function ComposerTextarea({
  textareaRef,
  value,
  onChange,
  liveSegments,
  isLive,
  isReadOnly,
  isKeyboardSubmitDisabled,
  motion: composerMotion,
  isClosing,
}: ComposerTextareaProps) {
  const tInput = useTranslations("chat.input");

  return (
    <motion.div
      {...composerMotion}
      animate={{ opacity: isClosing ? [1, 0.4, 1] : 1 }}
      className="relative max-md:min-w-0 max-md:self-center max-md:[grid-area:text]"
      initial={false}
    >
      <PromptInputTextarea
        className={cn(
          "min-w-0 grow resize-none border-0! border-none! bg-transparent text-ink outline-none [-ms-overflow-style:none] [scrollbar-width:none] placeholder:text-ink-3 [&::-webkit-scrollbar]:hidden",
          COMPOSER_TEXTAREA_TYPOGRAPHY,
          // While dictating, the overlay draws the text (ink and grey).
          isLive && "text-transparent",
          // At rest: one line of placeholder between the two buttons.
          "max-md:group-data-[expanded=false]/composer:overflow-hidden max-md:group-data-[expanded=false]/composer:whitespace-nowrap max-md:group-data-[expanded=false]/composer:px-2 max-md:group-data-[expanded=false]/composer:py-2.5",
          "max-md:group-data-[moving=true]/composer:caret-transparent"
        )}
        data-testid="multimodal-input"
        disableAutoResize={false}
        disableKeyboardSubmit={isKeyboardSubmitDisabled}
        maxHeight={COMPOSER_TEXTAREA_MAX_HEIGHT}
        minHeight={COMPOSER_TEXTAREA_MIN_HEIGHT}
        onChange={onChange}
        placeholder={tInput("placeholder")}
        readOnly={isReadOnly}
        ref={textareaRef}
        rows={1}
        value={value}
      />
      {liveSegments && (
        <VoiceLiveText segments={liveSegments} textareaRef={textareaRef} />
      )}
    </motion.div>
  );
}
