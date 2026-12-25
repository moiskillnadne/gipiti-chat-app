const SAFE_EXTENSION_PATTERN = /^[a-z0-9]{1,10}$/i;

/**
 * The extension of a file name in a form that is safe to log: `.heic` when it is
 * 1 to 10 latin letters or digits, `none` without a dot, else `other` (the text
 * after a dot can be a piece of the name itself).
 */
export const toSafeExtension = (filename: string): string => {
  const dotIndex = filename.lastIndexOf(".");
  if (dotIndex === -1) {
    return "none";
  }
  const extension = filename.slice(dotIndex + 1);

  return SAFE_EXTENSION_PATTERN.test(extension)
    ? `.${extension.toLowerCase()}`
    : "other";
};
