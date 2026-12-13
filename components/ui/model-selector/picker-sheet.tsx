"use client";

import {
  animate,
  AnimatePresence,
  motion,
  type PanInfo,
  useDragControls,
  useMotionValue,
  useReducedMotion,
} from "framer-motion";
import { Dialog } from "radix-ui";
import { type PointerEvent, type ReactNode, type RefObject, useRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { SheetDragContext } from "./sheet-drag-context";

const SHEET_EASE = [0.22, 1, 0.36, 1] as const;
/** The sheet closes when it was dragged this far (of its height) or this fast. */
const CLOSE_DRAG_FRACTION = 0.25;
const CLOSE_DRAG_VELOCITY = 500;
const SETTLE_TRANSITION = { type: "spring", duration: 0.3, bounce: 0 } as const;

type PickerSheetProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Focus returns here on close: the sheet has no Dialog.Trigger of its own. */
  triggerRef: RefObject<HTMLElement | null>;
  searchRef: RefObject<HTMLInputElement | null>;
  children: ReactNode;
};

/** Phone container: a bottom sheet that slides up under a dimmed backdrop. */
export function PickerSheet({
  isOpen,
  onOpenChange,
  triggerRef,
  searchRef,
  children,
}: PickerSheetProps) {
  const t = useTranslations("modelList.picker");
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const offsetY = useMotionValue(0);
  const isReducedMotion = useReducedMotion();

  const handleDragEnd = (_event: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
    const sheetHeight = sheetRef.current?.offsetHeight ?? 0;
    const isFarEnough = info.offset.y > sheetHeight * CLOSE_DRAG_FRACTION;
    if (isFarEnough || info.velocity.y > CLOSE_DRAG_VELOCITY) {
      onOpenChange(false);
      return;
    }
    animate(
      offsetY,
      0,
      isReducedMotion ? { duration: 0 } : SETTLE_TRANSITION
    );
  };

  return (
    <Dialog.Root onOpenChange={onOpenChange} open={isOpen}>
      <AnimatePresence>
        {isOpen ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                animate={{ opacity: 1, transition: { duration: 0.25 } }}
                className="fixed inset-0 z-50 bg-ink/35"
                exit={{ opacity: 0, transition: { duration: 0.15 } }}
                initial={{ opacity: 0 }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              aria-describedby={undefined}
              asChild
              forceMount
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                triggerRef.current?.focus();
              }}
              onOpenAutoFocus={(event) => {
                // A phone has no hardware keyboard: focus the sheet, not the field
                // (that would open the on-screen keyboard over the list).
                event.preventDefault();
                const hasFinePointer =
                  window.matchMedia("(pointer: fine)").matches;
                (hasFinePointer ? searchRef.current : sheetRef.current)?.focus();
              }}
            >
              <motion.div
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: { duration: 0.4, ease: SHEET_EASE },
                }}
                className="fixed inset-x-0 top-21 bottom-0 z-50 flex flex-col rounded-t-[20px] bg-white shadow-[0_-12px_40px_-16px_rgba(20,22,26,.3)] outline-none"
                drag="y"
                dragConstraints={{ top: 0 }}
                dragControls={dragControls}
                dragElastic={{ top: 0, bottom: 0.2 }}
                dragListener={false}
                dragMomentum={false}
                exit={{
                  opacity: 0,
                  y: "100%",
                  transition: { duration: 0.25, ease: "easeIn" },
                }}
                initial={{ opacity: 0, y: "100%" }}
                onDragEnd={handleDragEnd}
                ref={sheetRef}
                style={{ y: offsetY }}
                tabIndex={-1}
              >
                <Dialog.Title className="sr-only">
                  {t("sheetTitle")}
                </Dialog.Title>
                <SheetDragContext.Provider
                  value={(event) => dragControls.start(event)}
                >
                  <div
                    aria-hidden="true"
                    className="flex flex-none touch-none justify-center pt-2"
                    onPointerDown={(event) => dragControls.start(event)}
                  >
                    <span className="h-1 w-9 rounded bg-rule-strong" />
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col">{children}</div>
                </SheetDragContext.Provider>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
