/** The composer textarea's size limits, shared by the textarea and the live-text overlay. */
export const COMPOSER_TEXTAREA_MIN_HEIGHT = 26;
export const COMPOSER_TEXTAREA_MAX_HEIGHT = 220;

/**
 * The textarea's padding and type. The live-text overlay copies it, so the
 * grey and ink words land exactly where the textarea's own text would be.
 */
export const COMPOSER_TEXTAREA_TYPOGRAPHY =
  "px-4 pt-3.5 pb-1.5 text-base leading-[1.5] md:px-[18px] md:text-[15px] md:leading-[1.6]";

/**
 * Sets the height from the content, as typing does. A value set from code
 * fires no `change` event, so the textarea does not resize on its own.
 */
export const fitTextareaToContent = (textarea: HTMLTextAreaElement): void => {
  textarea.style.height = `${COMPOSER_TEXTAREA_MIN_HEIGHT}px`;
  const contentHeight = Math.max(
    textarea.scrollHeight,
    COMPOSER_TEXTAREA_MIN_HEIGHT
  );
  textarea.style.height = `${Math.min(contentHeight, COMPOSER_TEXTAREA_MAX_HEIGHT)}px`;
};
