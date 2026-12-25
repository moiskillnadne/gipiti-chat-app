"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Plus } from "lucide-react";
import { type MouseEvent, useRef } from "react";

import { IconSwap } from "@/components/ui/icon-swap";
import { ModelSelector } from "@/components/ui/model-selector";
import { useModel } from "@/contexts/model-context";
import { useWebSearch } from "@/contexts/web-search-context";
import { usesSearchToggle } from "@/lib/ai/search-toggle";
import { getComposerActions } from "@/lib/chat/composer-primary-action";
import { useTranslations } from "@/lib/i18n/translate";
import { AddMenu } from "./add-menu";
import { GlobeOffIcon } from "./globe-off-icon";
import { PrimaryAction } from "./primary-action";
import { RoundButton } from "./round-button";
import type { AttachPickOptions } from "./use-composer-files";

type ComposerToolbarProps = {
  hasText: boolean;
  isStreaming: boolean;
  hasPendingUploads: boolean;
  isDictationAvailable: boolean;
  /** Off until the restored draft is on screen. */
  isAnimated: boolean;
  /** The toolbar took the dictation row's place: its icons swap back. */
  isReturning: boolean;
  onAttachPick: (accept: string, options?: AttachPickOptions) => void;
  onSelectModel: (modelId: string) => void;
  onStop: () => void;
  onDictate: () => void;
};

/** The row under the text: «+», the model, then microphone and send or stop. */
export function ComposerToolbar({
  hasText,
  isStreaming,
  hasPendingUploads,
  isDictationAvailable,
  isAnimated,
  isReturning,
  onAttachPick,
  onSelectModel,
  onStop,
  onDictate,
}: ComposerToolbarProps) {
  const tMenu = useTranslations("chat.input.addMenu");
  const { currentModelId } = useModel();
  const { isWebSearchEnabled, toggleWebSearch } = useWebSearch();
  const isSearchOff = !isWebSearchEnabled && usesSearchToggle(currentModelId);
  const actions = getComposerActions({
    hasText,
    isStreaming,
    hasPendingUploads,
    isDictationAvailable,
  });

  const addButtonRef = useRef<HTMLButtonElement>(null);

  // The globe goes away with the press: the focus moves to «+», without a ring
  // after a tap or a click.
  const turnSearchOn = (event: MouseEvent): void => {
    toggleWebSearch();
    const focusOptions: FocusOptions & { focusVisible?: boolean } =
      event.detail > 0 ? { focusVisible: false } : {};
    addButtonRef.current?.focus(focusOptions);
  };

  return (
    <div className="relative flex items-center gap-1.5 p-2">
      <AddMenu
        icon={
          <IconSwap isAnimated={isReturning}>
            <Plus className="size-[18px] max-md:size-5" strokeWidth={1.8} />
          </IconSwap>
        }
        isAttachDisabled={isStreaming}
        onAttachPick={onAttachPick}
        triggerRef={addButtonRef}
      />
      <motion.div
        animate={{ opacity: 1 }}
        className="flex min-w-0 flex-1 items-center gap-1.5"
        initial={isReturning ? { opacity: 0 } : false}
        transition={{ duration: 0.15 }}
      >
        <ModelSelector onSelectModel={onSelectModel} />
        <AnimatePresence initial={false}>
          {isSearchOff ? (
            <motion.div
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.2 } }}
              className="inline-flex flex-none"
              exit={{
                opacity: 0,
                scale: 0.96,
                transition: { duration: 0.15 },
              }}
              initial={{ opacity: 0, scale: 0.96 }}
            >
              <RoundButton
                aria-label={tMenu("searchOff")}
                data-testid="search-off-button"
                onClick={turnSearchOn}
              >
                <GlobeOffIcon />
              </RoundButton>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
      <PrimaryAction
        {...actions}
        isAnimated={isAnimated || isReturning}
        isReturning={isReturning}
        isStreaming={isStreaming}
        onDictate={onDictate}
        onStop={onStop}
      />
    </div>
  );
}
