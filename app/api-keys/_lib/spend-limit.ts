import { majorToMinorUnits } from "@/lib/billing/money";

/** The monthly limits the create and details forms offer, in major units. */
export const LIMIT_PRESETS_MAJOR = [500, 1000, 3000] as const;

/** What a new key gets unless the user picks another limit. */
export const DEFAULT_LIMIT_MAJOR = 1000;

/** A sanity cap for the "own amount" field; the contract itself sets none. */
export const MAX_CUSTOM_LIMIT_MAJOR = 1_000_000;

export type LimitChoice =
  | { kind: "preset"; major: number }
  | { kind: "custom"; text: string }
  | { kind: "none" };

export type LimitResolution =
  | { isValid: true; minor: number | null }
  | { isValid: false; error: "empty" | "invalid" | "tooLarge" };

export const DEFAULT_LIMIT_CHOICE: LimitChoice = {
  kind: "preset",
  major: DEFAULT_LIMIT_MAJOR,
};

const WHITESPACE = /\s/g;
const CUSTOM_AMOUNT = /^\d+(?:[.,]\d{1,2})?$/;

/**
 * The limit the form describes, in minor units (`null` for no limit). An own
 * amount is typed in major units ("1500", "1 500", "1500,50").
 */
export const resolveSpendLimit = (
  choice: LimitChoice,
  minorUnits: number
): LimitResolution => {
  if (choice.kind === "none") {
    return { isValid: true, minor: null };
  }
  if (choice.kind === "preset") {
    return {
      isValid: true,
      minor: majorToMinorUnits(choice.major, minorUnits),
    };
  }

  const text = choice.text.replace(WHITESPACE, "");
  if (text === "") {
    return { isValid: false, error: "empty" };
  }
  if (!CUSTOM_AMOUNT.test(text)) {
    return { isValid: false, error: "invalid" };
  }

  const major = Number(text.replace(",", "."));
  if (major <= 0) {
    return { isValid: false, error: "invalid" };
  }
  if (major > MAX_CUSTOM_LIMIT_MAJOR) {
    return { isValid: false, error: "tooLarge" };
  }

  const minor = majorToMinorUnits(major, minorUnits);

  return minor > 0
    ? { isValid: true, minor }
    : { isValid: false, error: "invalid" };
};

/** The form state that describes a key's stored limit. */
export const choiceFromLimitMinor = (
  limitMinor: number | null,
  minorUnits: number
): LimitChoice => {
  if (limitMinor === null) {
    return { kind: "none" };
  }

  const major = limitMinor / 10 ** minorUnits;
  const matchingPreset = LIMIT_PRESETS_MAJOR.find((preset) => preset === major);
  if (matchingPreset !== undefined) {
    return { kind: "preset", major: matchingPreset };
  }

  return { kind: "custom", text: String(major).replace(".", ",") };
};

/** Whether two form states stand for the same limit as typed. */
export const isSameLimitChoice = (
  first: LimitChoice,
  second: LimitChoice
): boolean => {
  if (first.kind === "preset" && second.kind === "preset") {
    return first.major === second.major;
  }
  if (first.kind === "custom" && second.kind === "custom") {
    return first.text === second.text;
  }

  return first.kind === "none" && second.kind === "none";
};
