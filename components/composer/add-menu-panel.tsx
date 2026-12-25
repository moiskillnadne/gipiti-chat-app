"use client";

import { AnimatePresence } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AnimatedHeight } from "@/components/ui/animated-height";
import { ignoreRepeatedClick } from "@/components/ui/bottom-sheet/ignore-repeated-click";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { useViewSettling } from "@/components/ui/bottom-sheet/use-view-settling";
import { ViewFrame } from "@/components/ui/bottom-sheet/view-frame";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { type AddMenuCapabilities, AddMenuRoot } from "./add-menu-root";
import { MenuRow } from "./menu-row";
import { ProjectList } from "./project-list";
import type { AttachPickOptions } from "./use-composer-files";

type Level = "root" | "projects";

export type AddMenuPanelProps = AddMenuCapabilities & {
  isPhone: boolean;
  onAttachPick: (accept: string, options?: AttachPickOptions) => void;
  onClose: () => void;
};

/** The content of «+», with its two levels. Mounted once per opening. */
export function AddMenuPanel(props: AddMenuPanelProps) {
  const { isPhone, onClose } = props;
  const tMenu = useTranslations("chat.input.addMenu");
  const [level, setLevel] = useState<Level>("root");
  const [isSearching, setIsSearching] = useState(false);
  const isSettling = useViewSettling(level);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusedLevelRef = useRef<Level>(level);
  const isDeeper = level === "projects";
  const direction = isDeeper ? 1 : -1;

  // Focus follows the levels: deeper to the back button, back to its row.
  useEffect(() => {
    if (focusedLevelRef.current === level) {
      return;
    }
    focusedLevelRef.current = level;
    const selector =
      level === "projects"
        ? '[data-picker-back="projects"]'
        : '[data-picker-opens="projects"]';
    rootRef.current
      ?.querySelector<HTMLElement>(selector)
      ?.focus({ preventScroll: true });
  }, [level]);

  const goBack = (): void => {
    setIsSearching(false);
    setLevel("root");
  };

  return (
    <AnimatedHeight className="flex flex-col" isAnimated={!isSearching}>
      <div
        className={cn(
          "flex max-h-(--sheet-max-height) min-h-0 flex-col md:max-h-(--radix-popover-content-available-height)",
          isSettling && "pointer-events-none"
        )}
        onClickCapture={ignoreRepeatedClick}
        ref={rootRef}
      >
        {isPhone ? (
          <SheetHeader
            backTarget={isDeeper ? "projects" : undefined}
            buttonLabel={tMenu(isDeeper ? "back" : "close")}
            isDeeper={isDeeper}
            onButtonClick={isDeeper ? goBack : onClose}
            title={tMenu(isDeeper ? "project" : "title")}
          />
        ) : null}
        <div className="relative flex min-h-0 flex-col overflow-y-auto">
          <AnimatePresence custom={direction} initial={false} mode="popLayout">
            <ViewFrame
              className="px-3.5 pb-(--sheet-bottom-space) md:p-1.5"
              direction={direction}
              key={level}
              view={level}
            >
              {isDeeper ? (
                <>
                  {isPhone ? null : (
                    <MenuRow
                      className="mb-1 font-medium"
                      data-picker-back="projects"
                      icon={<ChevronLeft size={16} strokeWidth={1.8} />}
                      label={tMenu("project")}
                      onClick={goBack}
                    />
                  )}
                  <ProjectList
                    isPhone={isPhone}
                    onDone={goBack}
                    onSearchingChange={setIsSearching}
                  />
                </>
              ) : (
                <AddMenuRoot
                  {...props}
                  onOpenProjects={() => setLevel("projects")}
                  onPicked={onClose}
                />
              )}
            </ViewFrame>
          </AnimatePresence>
        </div>
      </div>
    </AnimatedHeight>
  );
}
