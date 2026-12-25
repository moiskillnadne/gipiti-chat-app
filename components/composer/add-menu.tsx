"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useModel } from "@/contexts/model-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { supportsAttachments, supportsPdfInput } from "@/lib/ai/models";
import { usesSearchToggle } from "@/lib/ai/search-toggle";
import { useTranslations } from "@/lib/i18n/translate";
import { AddMenuPanel } from "./add-menu-panel";
import { COMPOSER_POPOVER_CLASS_NAME } from "./popover-class-name";
import { RoundButton } from "./round-button";
import type { AttachPickOptions } from "./use-composer-files";

type AddMenuProps = {
  /** An answer is running: files wait for the next message. */
  isAttachDisabled: boolean;
  onAttachPick: (accept: string, options?: AttachPickOptions) => void;
  /** The «+» glyph, so that it can swap with the dictation's ✕. */
  icon?: React.ReactNode;
};

/** «+»: what can be added to the message. A popover, or a sheet on phones. */
export function AddMenu({
  isAttachDisabled,
  onAttachPick,
  icon,
}: AddMenuProps) {
  const tMenu = useTranslations("chat.input.addMenu");
  const isPhone = useIsMobile();
  const { currentModelId } = useModel();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const handleClose = useCallback(() => setIsOpen(false), []);

  // Crossing the breakpoint would mount a second panel in the closing container.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on a breakpoint change only
  useEffect(() => {
    setIsOpen(false);
  }, [isPhone]);

  const panel = (
    <AddMenuPanel
      canAttachFiles={supportsAttachments(currentModelId)}
      hasSearchToggle={usesSearchToggle(currentModelId)}
      isAttachDisabled={isAttachDisabled}
      isPdfSupported={supportsPdfInput(currentModelId)}
      isPhone={isPhone}
      onAttachPick={onAttachPick}
      onClose={handleClose}
    />
  );

  return (
    <>
      <Popover onOpenChange={setIsOpen} open={isOpen && !isPhone}>
        <PopoverTrigger asChild>
          <RoundButton
            aria-expanded={isOpen}
            aria-label={tMenu("title")}
            data-testid="add-menu-button"
            ref={triggerRef}
            tone={isOpen && !isPhone ? "ink" : "soft"}
          >
            {icon ?? <Plus className="size-[18px] max-md:size-5" />}
          </RoundButton>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={tMenu("title")}
          className={`${COMPOSER_POPOVER_CLASS_NAME} w-[310px]`}
          collisionPadding={8}
          side="top"
          sideOffset={8}
        >
          {panel}
        </PopoverContent>
      </Popover>
      <BottomSheet
        isOpen={isOpen && isPhone}
        onOpenChange={setIsOpen}
        title={tMenu("title")}
        triggerRef={triggerRef}
      >
        {panel}
      </BottomSheet>
    </>
  );
}
