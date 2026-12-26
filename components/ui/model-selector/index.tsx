"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";

import { COMPOSER_POPOVER_CLASS_NAME } from "@/components/composer/popover-class-name";
import { useReportOverlay } from "@/components/composer/use-report-overlay";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useModel } from "@/contexts/model-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslations } from "@/lib/i18n/translate";
import { getModelButtonDetail } from "@/lib/model-picker/model-settings";
import type { PickerView } from "@/lib/model-picker/picker-view";
import { cn } from "@/lib/utils";

import { PickerPanel } from "./picker-panel";
import { ModelSelectorTrigger } from "./trigger";
import type { PickerShortcut } from "./use-picker-shortcut";

type ModelSelectorProps = {
  /** What picking a model does: the chat decides (select it, or open a new chat). */
  onSelectModel: (modelId: string) => void;
  /** True from the opening until the focus is back on the button. */
  onOpenStateChange?: (isOpen: boolean) => void;
};

// `!` because the base PopoverContent's own enter/exit classes sort later in the CSS.
const POPOVER_CLASS_NAME = cn(
  COMPOSER_POPOVER_CLASS_NAME,
  "w-[min(460px,calc(100vw-1rem))]"
);

function PureModelSelector({
  onSelectModel,
  onOpenStateChange,
}: ModelSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [initialView, setInitialView] = useState<PickerView>("home");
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
  const {
    currentModelId,
    getModelById,
    currentThinkingSetting,
    currentImageGenSetting,
    currentVideoGenSetting,
  } = useModel();
  const t = useTranslations("modelList");
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const shortcutRef = useRef<PickerShortcut | null>(null);

  const currentModel = getModelById(currentModelId);
  const buttonDetail = getModelButtonDetail({
    modelId: currentModelId,
    thinkingSetting: currentThinkingSetting,
    imageGenSetting: currentImageGenSetting,
    videoGenSetting: currentVideoGenSetting,
  });

  const handleOpenChange = useCallback((nextIsOpen: boolean) => {
    if (nextIsOpen) {
      setInitialView("home");
    }
    setIsOpen(nextIsOpen);
  }, []);

  const handleClose = useCallback(() => setIsOpen(false), []);
  useReportOverlay({
    isOpen,
    isSheet: isPhone,
    onChange: onOpenStateChange,
  });
  const handleClosed = useCallback(
    () => onOpenStateChange?.(false),
    [onOpenStateChange]
  );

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

  // Opened by the keys: the full list, ready for typing.
  useEffect(() => {
    if (!isOpen || isPhone || initialView !== "all") {
      return;
    }
    const focusTimer = window.setTimeout(() => {
      searchRef.current?.focus();
    }, 16);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen, isPhone, initialView]);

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
      if (isOpen && shortcutRef.current?.()) {
        return;
      }
      setInitialView("all");
      setIsOpen(!isOpen);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const panel = (
    <PickerPanel
      initialView={initialView}
      isPhone={isPhone}
      key={openingCount}
      onClose={handleClose}
      onSelectModel={handleSelect}
      ref={searchRef}
      shortcutRef={shortcutRef}
    />
  );

  return (
    <>
      <Popover onOpenChange={handleOpenChange} open={isOpen && !isPhone}>
        <PopoverTrigger asChild>
          <ModelSelectorTrigger
            detail={buttonDetail}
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
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            // The first screen: the tab the menu is on. The full list focuses
            // its search field (above).
            (event.currentTarget as HTMLElement | null)
              ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
              ?.focus({ preventScroll: true });
          }}
          side="top"
          sideOffset={8}
        >
          {panel}
        </PopoverContent>
      </Popover>
      <BottomSheet
        initialFocusRef={searchRef}
        isOpen={isOpen && isPhone}
        onClosed={handleClosed}
        onOpenChange={handleOpenChange}
        title={t("picker.sheetTitle")}
        triggerRef={triggerRef}
      >
        {panel}
      </BottomSheet>
    </>
  );
}

export const ModelSelector = memo(PureModelSelector);
