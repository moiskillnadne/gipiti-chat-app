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
import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useRef,
} from "react";

import { SheetDragContext } from "./sheet-drag-context";
import { useInputModality } from "./use-input-modality";

const SHEET_EASE = [0.22, 1, 0.36, 1] as const;
/** The sheet closes when it was dragged this far (of its height) or this fast. */
const CLOSE_DRAG_FRACTION = 0.25;
const CLOSE_DRAG_VELOCITY = 500;
const SETTLE_TRANSITION = { type: "spring", duration: 0.3, bounce: 0 } as const;

type BottomSheetProps = {
  isOpen: boolean;
  /** A sheet that cannot be closed now springs back from a drag. */
  isLocked?: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** The Dialog's name for screen readers. */
  title: string;
  /** Focus returns here on close: the sheet has no Dialog.Trigger of its own. */
  triggerRef: RefObject<HTMLElement | null>;
  /** Gets the focus on open when there is a fine pointer; else the sheet does. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** The sheet is gone and the focus is back on the trigger. */
  onClosed?: () => void;
  children: ReactNode;
};

/**
 * Phone container: a bottom sheet that slides up under a dimmed backdrop and is
 * as tall as its content. The content caps itself at `--sheet-max-height` and
 * pads its bottom by `--sheet-bottom-space` (the home indicator), so that a
 * white footer can reach the very edge.
 */
export function BottomSheet({
  isOpen,
  isLocked = false,
  onOpenChange,
  title,
  triggerRef,
  initialFocusRef,
  onClosed,
  children,
}: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragControls = useDragControls();
  const offsetY = useMotionValue(0);
  const isReducedMotion = useReducedMotion();
  const modalityRef = useInputModality(sheetRef);

  const handleDragEnd = (_event: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
    const sheetHeight = sheetRef.current?.offsetHeight ?? 0;
    const isFarEnough = info.offset.y > sheetHeight * CLOSE_DRAG_FRACTION;
    const isFlung = info.velocity.y > CLOSE_DRAG_VELOCITY;
    if (!isLocked && (isFarEnough || isFlung)) {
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
                // No ring on the trigger after a tap either.
                const focusOptions: FocusOptions & { focusVisible?: boolean } =
                  modalityRef.current === "pointer"
                    ? { focusVisible: false }
                    : {};
                triggerRef.current?.focus(focusOptions);
                onClosed?.();
              }}
              onOpenAutoFocus={(event) => {
                // A phone has no hardware keyboard: focus the sheet, not a field
                // (that would open the on-screen keyboard over the list).
                event.preventDefault();
                const hasFinePointer =
                  window.matchMedia("(pointer: fine)").matches;
                const initialElement = hasFinePointer
                  ? initialFocusRef?.current
                  : null;
                (initialElement ?? sheetRef.current)?.focus();
              }}
            >
              <motion.div
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: { duration: 0.4, ease: SHEET_EASE },
                }}
                className="fixed inset-x-0 bottom-0 z-50 flex flex-col overflow-clip rounded-t-[20px] bg-paper-2 shadow-[0_-12px_40px_-16px_rgba(20,22,26,.3)] outline-none data-[input=pointer]:[&_:focus-visible]:outline-none! [--sheet-bottom-space:max(22px,env(safe-area-inset-bottom))] [--sheet-max-height:calc(100dvh-84px)]"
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
                ref={(element) => {
                  sheetRef.current = element;
                  if (element) {
                    element.dataset.input = modalityRef.current;
                  }
                }}
                style={{ y: offsetY }}
                tabIndex={-1}
              >
                <Dialog.Title className="sr-only">{title}</Dialog.Title>
                <SheetDragContext.Provider
                  value={(event) => dragControls.start(event)}
                >
                  {children}
                </SheetDragContext.Provider>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
