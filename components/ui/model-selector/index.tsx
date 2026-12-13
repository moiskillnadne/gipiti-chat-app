"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useModel } from "@/contexts/model-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslations } from "@/lib/i18n/translate";

import { PickerPanel } from "./picker-panel";
import { PickerSheet } from "./picker-sheet";
import { ModelSelectorTrigger } from "./trigger";

type ModelSelectorProps = {
  /** What picking a model does: the chat decides (select it, or open a new chat). */
  onSelectModel: (modelId: string) => void;
};

// `!` because the base PopoverContent's own enter/exit classes sort later in the CSS.
const POPOVER_CLASS_NAME = [
  "h-[min(600px,calc(100dvh-120px))] w-[min(460px,calc(100vw-1rem))] overflow-hidden",
  "rounded-[14px] border-rule bg-white p-0 shadow-pop",
  "origin-(--radix-popover-content-transform-origin)",
  // A smaller start than the default, longer in than out, and no slide.
  "data-[state=open]:zoom-in-[0.96]! data-[state=closed]:zoom-out-[0.96]!",
  "data-[side=bottom]:slide-in-from-top-0! data-[side=top]:slide-in-from-bottom-0!",
  "data-[state=open]:duration-250 data-[state=closed]:duration-150 ease-out",
  // Reduced motion: fade only, no zoom.
  "motion-reduce:data-[state=open]:zoom-in-100! motion-reduce:data-[state=closed]:zoom-out-100!",
].join(" ");

export function ModelSelector({ onSelectModel }: ModelSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  // Every opening gets a fresh panel, even one that interrupts the exit animation
  // (Radix keeps the closing content mounted and would reuse its state).
  const [openingCount, setOpeningCount] = useState(0);
  const [wasOpen, setWasOpen] = useState(false);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setOpeningCount((count) => count + 1);
    }
  }
  const isPhone = useIsMobile();
  const { currentModelId, getModelById } = useModel();
  const t = useTranslations("modelList");
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const currentModel = getModelById(currentModelId);

  const handleClose = useCallback(() => setIsOpen(false), []);

  const handleSelect = useCallback(
    (modelId: string) => {
      onSelectModel(modelId);
      setIsOpen(false);
    },
    [onSelectModel]
  );

  // Crossing the breakpoint would mount a second panel in the closing container.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on a breakpoint change only
  useEffect(() => {
    setIsOpen(false);
  }, [isPhone]);

  useEffect(() => {
    if (!isOpen || isPhone) {
      return;
    }
    const focusTimer = window.setTimeout(() => {
      searchRef.current?.focus();
    }, 16);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen, isPhone]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // `code` too: on a Russian layout `key` is «л».
      const isKKey =
        event.key === "k" || event.key === "K" || event.code === "KeyK";
      const isToggle = isKKey && (event.metaKey || event.ctrlKey);
      if (!isToggle) {
        return;
      }
      event.preventDefault();
      setIsOpen((previous) => !previous);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const panel = (
    <PickerPanel
      isPhone={isPhone}
      key={openingCount}
      onClose={handleClose}
      onSelectModel={handleSelect}
      ref={searchRef}
    />
  );

  return (
    <>
      <Popover onOpenChange={setIsOpen} open={isOpen && !isPhone}>
        <PopoverTrigger asChild>
          <ModelSelectorTrigger
            isOpen={isOpen}
            model={currentModel}
            ref={triggerRef}
          />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={t("picker.dialogLabel")}
          className={POPOVER_CLASS_NAME}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          sideOffset={8}
        >
          {panel}
        </PopoverContent>
      </Popover>
      <PickerSheet
        isOpen={isOpen && isPhone}
        onOpenChange={setIsOpen}
        searchRef={searchRef}
        triggerRef={triggerRef}
      >
        {panel}
      </PickerSheet>
    </>
  );
}
