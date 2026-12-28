const MAX_TOKEN_CHARS = 4096;
/** A token is often copied with the word that goes before it in the header. */
const SCHEME_PREFIX_PATTERN = /^(?:bearer|oauth)\s+/i;
/** Visible ASCII only, so that nothing can be injected into a header. */
const TOKEN_PATTERN = /^[\x21-\x7e]+$/;

/** The token in what the user pasted, or null when it cannot be one. */
export const readPastedToken = (pasted: string): string | null => {
  const token = pasted.trim().replace(SCHEME_PREFIX_PATTERN, "");

  return token.length <= MAX_TOKEN_CHARS && TOKEN_PATTERN.test(token)
    ? token
    : null;
};
