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

import { readInputDraft, writeInputDraft } from "@/lib/chat/input-draft";
import { useTranslations } from "@/lib/i18n/translate";
import { useVoiceDictation } from "./use-voice-dictation";
import { useVoiceKeyboard } from "./use-voice-keyboard";
import {
  isTouchDevice,
  useIsVoiceDictationSupported,
} from "./use-voice-support";
import type { VoiceDictation } from "./voice-dictation-types";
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
  const pendingCaretRef = useRef<{ value: string; caret: number } | null>(null);

  const handleResult = useCallback(
    (text: string) => {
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
      setInput(merged.value);
    },
    [setInput, tVoice]
  );

  // The composer goes away mid-dictation (the user opened another chat): the
  // words are not lost, they join the draft of the chat where they began.
  const handleAbandon = useCallback((text: string) => {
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
  }, []);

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
    dictationStartRef.current = started;
    setDictationStart(started);
    setAnnouncement("");
    dictation.start();
  }, [chatId, dictation, input, phase, textareaRef]);

  const cancel = useCallback(() => {
    dictationStartRef.current = null;
    setDictationStart(null);
    setAnnouncement("");
    dictation.cancel();
  }, [dictation]);

  useEffect(() => {
    if (phase === "recording") {
      setAnnouncement(tVoice("announceStarted"));
    } else if (phase === "finalizing") {
      setAnnouncement(tVoice("announceRecognizing"));
    }
  }, [phase, tVoice]);

  useVoiceKeyboard({
    phase,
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
  }, [input, textareaRef]);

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
    cancel,
  };
};
