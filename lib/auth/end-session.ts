type EndSessionDeps = {
  /** Rejects when the request did not get through. */
  signOut: () => Promise<void>;
  /** Rejects when the server could not be asked. */
  hasSession: () => Promise<boolean>;
};

export const MAX_SIGN_OUT_ATTEMPTS = 3;

/**
 * Signs out until the server sees no session. A session read that was in
 * flight can answer after a sign-out and set the cookie again.
 *
 * Resolves to `false` when the session outlived every attempt. A check that
 * fails after a sign-out that got through counts as signed out, so the user is
 * not held on the page: `/login` sends a user who is still signed in to
 * `/chat`, so it never poses as signed out. Rejects when a sign-out fails.
 */
export const endSession = async ({
  signOut,
  hasSession,
}: EndSessionDeps): Promise<boolean> => {
  for (let attempt = 0; attempt < MAX_SIGN_OUT_ATTEMPTS; attempt += 1) {
    await signOut();
    try {
      if (!(await hasSession())) {
        return true;
      }
    } catch (error) {
      console.error("[auth] Could not check the session after sign-out", error);

      return true;
    }
  }

  return false;
};
