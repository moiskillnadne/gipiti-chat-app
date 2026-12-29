export type DoubleService = "yandex" | "vk";

/** Who comes back from the service. */
export type DoubleProfile = {
  id: string;
  /** Left out: the service gives no e-mail. */
  email?: string;
  firstName?: string;
  lastName?: string;
};

/**
 * What the person does on the authorize page. `down`, `slow` and `profile-down`
 * come back like `approve` does; only the calls that follow behave differently.
 */
export type DoubleAnswer =
  | {
      outcome: "approve" | "down" | "slow" | "profile-down";
      profile: DoubleProfile;
    }
  | { outcome: "cancel" };

export type DoubleOutcome = DoubleAnswer["outcome"];
