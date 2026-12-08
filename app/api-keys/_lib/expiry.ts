const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** `keep` leaves a stored expiry as it is (the details form only). */
export type ExpiryChoice = "keep" | "never" | "days30" | "days90" | "year1";

/** What the user may pick for a new key. */
export const NEW_KEY_EXPIRY_CHOICES: readonly ExpiryChoice[] = [
  "never",
  "days30",
  "days90",
  "year1",
];

/** What the user may pick for a key that already has an expiry. */
export const EXISTING_KEY_EXPIRY_CHOICES: readonly ExpiryChoice[] = [
  "keep",
  ...NEW_KEY_EXPIRY_CHOICES,
];

/**
 * The expiry the choice stands for, as an ISO date-time. `null` is "never";
 * `undefined` is "keep" (the field is not sent, so the server leaves it).
 */
export const resolveExpiresAt = (
  choice: ExpiryChoice,
  now: Date
): string | null | undefined => {
  switch (choice) {
    case "keep":
      return;
    case "never":
      return null;
    case "days30":
      return new Date(now.getTime() + 30 * MS_PER_DAY).toISOString();
    case "days90":
      return new Date(now.getTime() + 90 * MS_PER_DAY).toISOString();
    case "year1": {
      const expiresAt = new Date(now);
      expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1);

      return expiresAt.toISOString();
    }
    default:
      return;
  }
};
