"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRef, useState } from "react";
import { COMPOSER_POPOVER_CLASS_NAME } from "@/components/composer/popover-class-name";
import { ProjectList } from "@/components/composer/project-list";
import { ProjectSwatch } from "@/components/composer/project-swatch";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SwapLabel } from "@/components/ui/swap-label";
import { useProject } from "@/contexts/project-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslations } from "@/lib/i18n/translate";

/** The chat's project, shown only while one is chosen; opens the list. */
export function ProjectChip({ onRemoved }: { onRemoved: () => void }) {
  const tMenu = useTranslations("chat.input.addMenu");
  const isPhone = useIsMobile();
  const { currentProjectId, projects } = useProject();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  // A chip that only waited for the list to load does not animate in.
  const [hadProjectAtMount] = useState(currentProjectId !== null);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && currentProjectId === null && hadProjectAtMount) {
    setHasChanged(true);
  }
  const project = projects.find((entry) => entry.id === currentProjectId);
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;
  const close = (): void => setIsOpen(false);
  const isQuiet = hadProjectAtMount && !hasChanged;

  return (
    <>
      <Popover onOpenChange={setIsOpen} open={isOpen && !isPhone}>
        <AnimatePresence initial={false}>
          {project ? (
            <motion.div
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.2 } }}
              className="flex min-w-0"
              exit={{
                opacity: 0,
                scale: 0.96,
                transition: { duration: 0.15 },
              }}
              initial={isQuiet ? false : { opacity: 0, scale: 0.96 }}
              key="chip"
            >
              <PopoverTrigger asChild>
                <button
                  aria-expanded={isOpen}
                  aria-haspopup="dialog"
                  className="relative inline-flex h-[34px] min-w-0 max-w-[320px] items-center gap-2 rounded-full border border-rule bg-white pr-3.5 pl-3 text-[14px] text-ink transition-[background-color,transform] duration-150 ease-canon hover:bg-paper-2 active:scale-[0.96] max-md:h-11 max-md:text-[15px]"
                  data-testid="project-chip"
                  ref={triggerRef}
                  type="button"
                >
                  <span className="sr-only">{`${tMenu("project")}: `}</span>
                  <ProjectSwatch className="size-[15px]" project={project} />
                  <SwapLabel
                    className="min-w-0"
                    isTruncated
                    swapKey={project.name}
                  >
                    {project.name}
                  </SwapLabel>
                </button>
              </PopoverTrigger>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <PopoverContent
          align="start"
          aria-label={tMenu("project")}
          className={`${COMPOSER_POPOVER_CLASS_NAME} w-[310px] p-1.5`}
          collisionPadding={8}
          // «Без проекта» takes the chip away: the focus goes on to the text,
          // not to nowhere. A phone's sheet leaves it, to keep the keyboard shut.
          onCloseAutoFocus={(event) => {
            if (currentProjectIdRef.current === null) {
              event.preventDefault();
              onRemoved();
            }
          }}
          side="bottom"
          sideOffset={8}
        >
          <ProjectList isPhone={false} onDone={close} />
        </PopoverContent>
      </Popover>
      <BottomSheet
        isOpen={isOpen && isPhone}
        onOpenChange={setIsOpen}
        title={tMenu("project")}
        triggerRef={triggerRef}
      >
        <SheetHeader
          buttonLabel={tMenu("close")}
          isDeeper={false}
          onButtonClick={close}
          title={tMenu("project")}
        />
        <div className="max-h-(--sheet-max-height) min-h-0 overflow-y-auto px-3.5 pb-(--sheet-bottom-space)">
          <ProjectList isPhone onDone={close} />
        </div>
      </BottomSheet>
    </>
  );
}
