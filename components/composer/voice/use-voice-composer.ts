"use client";

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { toast } from "sonner";

import { readInputDraft, writeInputDraft } from "@/lib/chat/input-draft";
import { useTranslations } from "@/lib/i18n/translate";
import { useVoiceDictation } from "./use-voice-dictation";
import { useVoiceKeyboard } from "./use-voice-keyboard";
import {
  isTouchDevice,
  useIsVoiceDictationSupported,
} from "./use-voice-support";
import type { VoiceDictation } from "./voice-dictation-types";
import { createVoiceSendController } from "./voice-send-intent";
import {
  captureVoiceInsertionPoint,
  mergeVoiceResult,
  mergeVoiceText,
  type VoiceInsertionPoint,
  type VoiceTextSegments,
} from "./voice-text-merge";
import { fitTextareaToContent } from "./voice-textarea";

/** What the composer looked like when the dictation began. */
type DictationStart = {
  chatId: string;
  originalValue: string;
  insertion: VoiceInsertionPoint;
};

type UseVoiceComposerOptions = {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** The composer form, for the Esc and Enter keys. */
  containerRef: RefObject<HTMLElement | null>;
  /**
   * Called once, after `finishAndSend` and the final text has landed in
   * `input` (so the callback sees the merged text). It decides whether the
   * message can really go out.
   */
  onSendAfterDictation?: () => void;
};

export type VoiceComposer = {
  dictation: VoiceDictation;
  isSupported: boolean;
  /** A dictation is under way (starting, recording or finalizing). */
  isActive: boolean;
  /** The textarea shows the live text instead of `input`. */
  isLive: boolean;
  /** The live text split into ink and grey, when `isLive`. */
  liveSegments: VoiceTextSegments | null;
  /** The live text as a plain string, for the textarea's own value. */
  liveValue: string | null;
  /** For the aria-live region. */
  announcement: string;
  toggle: () => void;
  finish: () => void;
  /** Finishes, then sends the message once the final text is in `input`. */
  finishAndSend: () => void;
  cancel: () => void;
};

/**
 * Connects the dictation to the composer. While it runs `input` is left
 * alone: the live text is computed from the text at the start and the
 * transcript, so cancelling restores the original with nothing to undo, and
 * the interim words can never reach the saved draft. At the end the text is
 * merged at the caret captured at the start.
 */
export const useVoiceComposer = ({
  chatId,
  input,
  setInput,
  textareaRef,
  containerRef,
  onSendAfterDictation,
}: UseVoiceComposerOptions): VoiceComposer => {
  const tVoice = useTranslations("chat.input.voice");
  const isSupported = useIsVoiceDictationSupported();
  const [dictationStart, setDictationStart] = useState<DictationStart | null>(
    null
  );
  const [announcement, setAnnouncement] = useState("");
  const dictationStartRef = useRef<DictationStart | null>(null);
  const latestRef = useRef({ chatId, input });
  latestRef.current = { chatId, input };
  const onSendAfterDictationRef = useRef(onSendAfterDictation);
  onSendAfterDictationRef.current = onSendAfterDictation;
  const tVoiceRef = useRef(tVoice);
  tVoiceRef.current = tVoice;
  const [sendController] = useState(() =>
    createVoiceSendController({
      onSend: () => onSendAfterDictationRef.current?.(),
      onIncompleteResult: () =>
        toast.message(tVoiceRef.current("insertedNotSent")),
    })
  );
  const wasActiveRef = useRef(false);
  const pendingCaretRef = useRef<{ value: string; caret: number } | null>(null);

  const handleResult = useCallback(
    (text: string, { isComplete }: { isComplete: boolean }) => {
      const started = dictationStartRef.current;
      dictationStartRef.current = null;
      if (!started) {
        return;
      }
      setDictationStart(null);
      setAnnouncement(tVoice("announceInserted"));

      const merged = mergeVoiceResult({
        currentValue: latestRef.current.input,
        startValue: started.originalValue,
        insertion: started.insertion,
        text,
      });
      pendingCaretRef.current = { value: merged.value, caret: merged.caret };
      sendController.recordResult(merged.value, isComplete);
      setInput(merged.value);
    },
    [sendController, setInput, tVoice]
  );

  // The composer goes away mid-dictation (the user opened another chat): the
  // words are not lost, they join the draft of the chat where they began.
  const handleAbandon = useCallback(
    (text: string) => {
      // An abandoned run never sends: the words only join the old chat's draft.
      sendController.clear();
      const started = dictationStartRef.current;
      dictationStartRef.current = null;
      if (!started) {
        return;
      }
      const draft = readInputDraft(started.chatId);
      const merged = mergeVoiceResult({
        currentValue: draft,
        startValue: started.originalValue,
        insertion: started.insertion,
        text,
      });
      writeInputDraft(started.chatId, merged.value);
    },
    [sendController]
  );

  const dictation = useVoiceDictation({
    onResult: handleResult,
    onAbandon: handleAbandon,
  });
  const { phase } = dictation;
  const isActive = phase !== "idle";

  const toggle = useCallback(() => {
    if (phase === "recording") {
      dictation.finish();
      return;
    }
    if (phase !== "idle") {
      return;
    }
    const textarea = textareaRef.current;
    const hasCaret = textarea !== null && document.activeElement === textarea;
    const started: DictationStart = {
      chatId,
      originalValue: input,
      insertion: captureVoiceInsertionPoint(
        input,
        hasCaret
          ? { start: textarea.selectionStart, end: textarea.selectionEnd }
          : null
      ),
    };
    sendController.clear();
    dictationStartRef.current = started;
    setDictationStart(started);
    setAnnouncement("");
    dictation.start();
  }, [chatId, dictation, input, phase, sendController, textareaRef]);

  const finishAndSend = useCallback(() => {
    if (phase !== "recording") {
      return;
    }
    sendController.arm();
    dictation.finish();
  }, [dictation, phase, sendController]);

  const cancel = useCallback(() => {
    sendController.clear();
    dictationStartRef.current = null;
    setDictationStart(null);
    setAnnouncement("");
    dictation.cancel();
  }, [dictation, sendController]);

  // The run ended without a result (nothing heard, an error): the promise to
  // send is void, or a later manual edit could trigger it.
  useEffect(() => {
    if (phase !== "idle") {
      wasActiveRef.current = true;
      return;
    }
    sendController.settleWithoutResult();
    if (!wasActiveRef.current) {
      return;
    }
    wasActiveRef.current = false;
    // The row that held the focus is gone (✕, an error): give it back.
    const { activeElement } = document;
    const hasLostFocus = !activeElement || activeElement === document.body;
    if (hasLostFocus && !isTouchDevice()) {
      textareaRef.current?.focus();
    }
  }, [phase, sendController, textareaRef]);

  useEffect(() => {
    if (phase === "recording") {
      setAnnouncement(tVoice("announceStarted"));
    } else if (phase === "finalizing") {
      setAnnouncement(tVoice("announceRecognizing"));
    }
  }, [phase, tVoice]);

  useVoiceKeyboard({
    phase,
    isOffline: dictation.isOffline,
    containerRef,
    onFinish: dictation.finish,
    onCancel: cancel,
  });

  const isLive = isActive && dictationStart?.chatId === chatId;
  const live = useMemo(
    () =>
      isLive && dictationStart
        ? mergeVoiceText({
            originalValue: dictationStart.originalValue,
            insertion: dictationStart.insertion,
            transcript: dictation.transcript,
          })
        : null,
    [dictation.transcript, dictationStart, isLive]
  );

  // The caret goes after the inserted text, once React has put the text in.
  useLayoutEffect(() => {
    const pending = pendingCaretRef.current;
    const textarea = textareaRef.current;
    if (!(pending && textarea) || input !== pending.value) {
      return;
    }
    pendingCaretRef.current = null;
    fitTextareaToContent(textarea);
    // Focusing a touch device's textarea would pop the keyboard up.
    if (!isTouchDevice()) {
      textarea.focus();
    }
    textarea.setSelectionRange(pending.caret, pending.caret);
    if (pending.caret === pending.value.length) {
      textarea.scrollTop = textarea.scrollHeight;
    }
    sendController.inputSettled(input);
  }, [input, sendController, textareaRef]);

  return {
    dictation,
    isSupported,
    isActive,
    isLive,
    liveSegments: live?.segments ?? null,
    liveValue: live?.value ?? null,
    announcement,
    toggle,
    finish: dictation.finish,
    finishAndSend,
    cancel,
  };
};
