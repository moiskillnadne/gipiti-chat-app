import { api } from "@/client/shared/api/orpc-client";

/** The success screen does not wait longer than this to learn of the checkbox. */
export const CONSENT_READ_CAP_MS = 2000;

const readIsOffered = async (): Promise<boolean> => {
  try {
    const { isAvailable, isEmailVerified } =
      await api.me.emailPreferences.get();

    return isAvailable && isEmailVerified;
  } catch {
    // The screen is then as without the checkbox.
    return false;
  }
};

/**
 * Whether to show the checkbox of the letters on the success screen. Read after
 * the confirmation and before the screen appears, so nothing on it moves later.
 */
export const readConsentOffer = (): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), CONSENT_READ_CAP_MS);
  });

  return Promise.race([readIsOffered(), cap]).finally(() =>
    clearTimeout(timer)
  );
};
