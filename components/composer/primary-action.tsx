"use client";

import { AnimatePresence, motion } from "framer-motion";

import { IconSwap } from "@/components/ui/icon-swap";
import type {
  ComposerActions,
  ComposerPrimaryAction,
} from "@/lib/chat/composer-primary-action";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { ArrowUpIcon, StopIcon } from "../icons";
import { Hint } from "./hint";
import { RoundButton } from "./round-button";
import { useSendGraceAfterStop } from "./use-send-grace-after-stop";
import { VoiceButton } from "./voice/voice-button";

const SPRING = { type: "spring", duration: 0.3, bounce: 0 } as const;
const INSTANT = { duration: 0 } as const;

/** The colour of the circle under the main button. */
const CIRCLE_CLASSES: Readonly<
  Record<Exclude<ComposerPrimaryAction, "dictate">, string>
> = {
  send: "bg-citrus",
  "send-disabled": "bg-paper-2",
  stop: "bg-ink",
};

type PrimaryActionProps = ComposerActions & {
  isStreaming: boolean;
  /** Off while the page is showing for the first time. */
  isAnimated: boolean;
  /** The toolbar took the dictation row's place: the icons swap back. */
  isReturning: boolean;
  onStop: () => void;
  onDictate: () => void;
  /** The main button left after its exit animation. */
  onControlGone: () => void;
};

/** The right end of the toolbar: the microphone and the main button. */
export function PrimaryAction({
  primary,
  hasSecondaryMic,
  isStreaming,
  isAnimated,
  isReturning,
  onStop,
  onDictate,
  onControlGone,
}: PrimaryActionProps) {
  const tInput = useTranslations("chat.input");
  const { isInSendGrace, noteStopRequested } =
    useSendGraceAfterStop(isStreaming);
  const hasMic = primary === "dictate" || hasSecondaryMic;

  // Not positioned: the leaving button is placed against the row, whose left
  // edge stays put while this group shrinks.
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {hasMic ? (
        <motion.div
          className={cn(
            "inline-flex",
            // The resting field has one button. The hidden microphone keeps a
            // box in the main button's place, or Motion would fly it in from
            // the corner when it takes that place.
            primary !== "dictate" &&
              "max-md:group-data-[expanded=false]/composer:invisible max-md:group-data-[expanded=false]/composer:absolute"
          )}
          layout="position"
          layoutDependency={primary}
          transition={isAnimated ? SPRING : INSTANT}
        >
          <IconSwap isAnimated={isReturning}>
            <VoiceButton
              isPrimary={primary === "dictate"}
              onStart={() => {
                // A double-click on stop must not start a dictation: the mic
                // slid into its slot.
                if (!(primary === "dictate" && isInSendGrace())) {
                  onDictate();
                }
              }}
            />
          </IconSwap>
        </motion.div>
      ) : null}
      <AnimatePresence
        initial={false}
        mode="popLayout"
        onExitComplete={onControlGone}
      >
        {primary === "dictate" ? null : (
          <motion.div
            animate={{ opacity: 1, scale: 1 }}
            className="relative inline-flex"
            exit={{ opacity: 0, scale: 0.25, transition: { duration: 0.15 } }}
            initial={isAnimated ? { opacity: 0, scale: 0.25 } : false}
            key="main"
            transition={SPRING}
          >
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-0 rounded-full transition-colors duration-150 ease-canon",
                CIRCLE_CLASSES[primary]
              )}
            />
            {/* Two buttons with their own keys, never one reused: a click that
                started on stop must not end on send. */}
            {primary === "stop" ? (
              <RoundButton
                aria-label={tInput("stop")}
                className="text-paper"
                data-testid="stop-button"
                key="stop"
                onClick={(event) => {
                  event.preventDefault();
                  noteStopRequested();
                  onStop();
                }}
                tone="bare"
              >
                <IconSwap isAnimated={isAnimated}>
                  <StopIcon size={13} />
                </IconSwap>
              </RoundButton>
            ) : (
              <Hint
                key="send"
                lines={
                  primary === "send"
                    ? [tInput("sendHint"), tInput("newLineHint")]
                    : []
                }
              >
                <RoundButton
                  aria-label={tInput("send")}
                  className="text-ink disabled:text-ink-4"
                  data-testid="send-button"
                  disabled={primary === "send-disabled"}
                  onClick={(event) => {
                    // A double-click on stop must not submit what is typed. An
                    // answer that ended by itself starts no grace.
                    if (isInSendGrace()) {
                      event.preventDefault();
                    }
                  }}
                  tone="bare"
                  type="submit"
                >
                  <IconSwap isAnimated={isAnimated}>
                    <ArrowUpIcon size={16} />
                  </IconSwap>
                </RoundButton>
              </Hint>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
