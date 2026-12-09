const TRAILING_SLASHES = /\/+$/;

const warnedVariables = new Set<string>();

const warnInvalidFrontUrlOnce = (
  variableName: string,
  logPrefix: string,
  consequence: string
): void => {
  if (warnedVariables.has(variableName)) {
    return;
  }

  warnedVariables.add(variableName);
  // The value is never printed: it may have been pasted with a credential.
  console.warn(
    `${logPrefix} ${variableName} is not an https URL without a query, ` +
      `a hash or credentials; it is ignored and ${consequence}.`
  );
};

/**
 * The base URL of a front on our own proxy, read from the environment variable
 * `variableName` (e.g. `https://gipiti.ru/_blob-upload`), without a trailing
 * slash, or null when it is unset or invalid. Read at call time. An invalid
 * value is logged once per variable, never printed, and treated as unset: the
 * browser then goes direct (`consequence` words that in the warning), which
 * is always a working answer.
 */
export const readFrontUrl = (
  variableName: string,
  logPrefix: string,
  consequence: string
): string | null => {
  const rawValue = process.env[variableName]?.trim();
  if (!rawValue) {
    return null;
  }

  try {
    const parsed = new URL(rawValue);
    const isValid =
      parsed.protocol === "https:" &&
      !parsed.search &&
      !parsed.hash &&
      !parsed.username &&
      !parsed.password;
    if (isValid) {
      return `${parsed.origin}${parsed.pathname.replace(TRAILING_SLASHES, "")}`;
    }
  } catch {
    // An unparsable value is reported below, with the other invalid ones.
  }

  warnInvalidFrontUrlOnce(variableName, logPrefix, consequence);
  return null;
};
