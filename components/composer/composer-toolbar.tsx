"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Plus } from "lucide-react";
import { type MouseEvent, useCallback, useRef } from "react";

import { IconSwap } from "@/components/ui/icon-swap";
import { ModelSelector } from "@/components/ui/model-selector";
import { useModel } from "@/contexts/model-context";
import { useWebSearch } from "@/contexts/web-search-context";
import { usesSearchToggle } from "@/lib/ai/search-toggle";
import { getComposerActions } from "@/lib/chat/composer-primary-action";
import { useTranslations } from "@/lib/i18n/translate";
import { AddMenu } from "./add-menu";
import type { ComposerMotion } from "./composer-motion";
import { GlobeOffIcon } from "./globe-off-icon";
import { PrimaryAction } from "./primary-action";
import { RoundButton } from "./round-button";
import type { AttachPickOptions } from "./use-composer-files";
import { DESKTOP_QUERY } from "./use-composer-focus";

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
  onAddMenuOpenChange: (isOpen: boolean) => void;
  onModelMenuOpenChange: (isOpen: boolean) => void;
  /** A button left after its exit animation. */
  onControlGone: () => void;
  /** See `ComposerFrame`: what moves when the field grows. */
  motion: ComposerMotion;
};

/** «+» and the main button keep their corners; the text passes under «+». */
const PLUS_CELL_CLASS =
  "inline-flex flex-none max-md:relative max-md:z-1 max-md:m-[7px] max-md:mr-0 max-md:self-end max-md:[grid-area:plus] max-md:group-data-[expanded=true]/composer:mt-2 max-md:group-data-[expanded=true]/composer:mb-2 max-md:group-data-[expanded=true]/composer:ml-2";
const MAIN_CELL_CLASS =
  "flex shrink-0 max-md:m-[7px] max-md:ml-0 max-md:self-end max-md:[grid-area:main] max-md:group-data-[expanded=true]/composer:mt-2 max-md:group-data-[expanded=true]/composer:mr-2 max-md:group-data-[expanded=true]/composer:mb-2";
/** At rest it is out of the grid, so that it can fade where it stood. */
const MODEL_CELL_CLASS =
  "flex min-w-0 flex-1 max-md:my-2 max-md:[grid-area:model] max-md:group-data-[expanded=false]/composer:pointer-events-none max-md:group-data-[expanded=false]/composer:absolute max-md:group-data-[expanded=false]/composer:bottom-0 max-md:group-data-[expanded=false]/composer:left-[58px] max-md:group-data-[expanded=false]/composer:[grid-area:auto]";
/**
 * In: opacity and 8 px from the left, 200 ms after 60 ms. Out: opacity only,
 * 120 ms; it moves back once it is gone. Nothing moves on the first render.
 */
const MODEL_FADE_CLASS =
  "flex min-w-0 flex-1 max-md:group-data-[animated=true]/composer:[transition:opacity_200ms_60ms,translate_200ms_60ms,visibility_0s_60ms] max-md:group-data-[expanded=false]/composer:invisible max-md:group-data-[expanded=false]/composer:opacity-0 max-md:group-data-[expanded=false]/composer:motion-safe:-translate-x-2 max-md:group-data-[animated=true]/composer:group-data-[expanded=false]/composer:[transition:opacity_120ms,translate_0s_120ms,visibility_0s_120ms]";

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
  onAddMenuOpenChange,
  onModelMenuOpenChange,
  onControlGone,
  motion: composerMotion,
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

  // Cmd/Ctrl+K opens the sheet at rest too, where the model button is hidden
  // and cannot take the focus back.
  const wasModelMenuOpenRef = useRef(false);
  const handleModelMenuOpenChange = useCallback(
    (isOpen: boolean): void => {
      const isClosing = wasModelMenuOpenRef.current && !isOpen;
      wasModelMenuOpenRef.current = isOpen;
      if (
        isClosing &&
        document.activeElement === document.body &&
        !window.matchMedia(DESKTOP_QUERY).matches
      ) {
        const focusOptions: FocusOptions & { focusVisible?: boolean } = {
          focusVisible: false,
        };
        addButtonRef.current?.focus(focusOptions);
      }
      onModelMenuOpenChange(isOpen);
    },
    [onModelMenuOpenChange]
  );

  // The globe goes away with the press: the focus moves to «+», without a ring
  // after a tap or a click.
  const turnSearchOn = (event: MouseEvent): void => {
    toggleWebSearch();
    const focusOptions: FocusOptions & { focusVisible?: boolean } =
      event.detail > 0 ? { focusVisible: false } : {};
    addButtonRef.current?.focus(focusOptions);
  };

  // Below `md` the row dissolves: its three parts are cells of the form's grid.
  return (
    <div className="relative flex items-center gap-1.5 p-2 max-md:contents">
      <motion.div {...composerMotion} className={PLUS_CELL_CLASS}>
        <AddMenu
          icon={
            <IconSwap isAnimated={isReturning}>
              <Plus className="size-[18px] max-md:size-5" strokeWidth={1.8} />
            </IconSwap>
          }
          isAttachDisabled={isStreaming}
          onAttachPick={onAttachPick}
          onOpenStateChange={onAddMenuOpenChange}
          triggerRef={addButtonRef}
        />
      </motion.div>
      <motion.div {...composerMotion} className={MODEL_CELL_CLASS}>
        <div className={MODEL_FADE_CLASS}>
          <motion.div
            animate={{ opacity: 1 }}
            className="flex min-w-0 flex-1 items-center gap-1.5"
            initial={isReturning ? { opacity: 0 } : false}
            transition={{ duration: 0.15 }}
          >
            <ModelSelector
              onOpenStateChange={handleModelMenuOpenChange}
              onSelectModel={onSelectModel}
            />
            <AnimatePresence initial={false}>
              {isSearchOff ? (
                <motion.div
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: { duration: 0.2 },
                  }}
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
        </div>
      </motion.div>
      <motion.div {...composerMotion} className={MAIN_CELL_CLASS}>
        <PrimaryAction
          {...actions}
          isAnimated={isAnimated || isReturning}
          isReturning={isReturning}
          isStreaming={isStreaming}
          onControlGone={onControlGone}
          onDictate={onDictate}
          onStop={onStop}
        />
      </motion.div>
    </div>
  );
}
