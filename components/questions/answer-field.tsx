"use client";

import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";

import { cn } from "@/lib/utils";

/** About six lines. */
const MAX_HEIGHT_PX = 156;
const MAX_LENGTH = 2000;

type AnswerFieldProps = {
  value: string;
  label: string;
  placeholder: string;
  onChange: (text: string) => void;
  onFocus: () => void;
  className?: string;
};

/** A textarea that starts at one line and grows with its text. */
export const AnswerField = forwardRef<HTMLTextAreaElement, AnswerFieldProps>(
  function ForwardedAnswerField(
    { value, label, placeholder, onChange, onFocus, className },
    ref
  ) {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => textareaRef.current as HTMLTextAreaElement);

    // biome-ignore lint/correctness/useExhaustiveDependencies: a new text has a new height
    useLayoutEffect(() => {
      const textarea = textareaRef.current;
      if (textarea) {
        textarea.style.height = "auto";
        // The border is outside `scrollHeight`.
        const border = textarea.offsetHeight - textarea.clientHeight;
        textarea.style.height = `${Math.min(textarea.scrollHeight + border, MAX_HEIGHT_PX)}px`;
      }
    }, [value]);

    return (
      <textarea
        aria-label={label}
        className={cn(
          // ym-disable-keys: Webvisor must not record the answer
          "ym-disable-keys block w-full min-w-0 resize-none overflow-y-auto bg-transparent text-[15px] text-ink leading-[22px] placeholder:text-ink-3",
          className
        )}
        maxLength={MAX_LENGTH}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        placeholder={placeholder}
        ref={textareaRef}
        rows={1}
        value={value}
      />
    );
  }
);
