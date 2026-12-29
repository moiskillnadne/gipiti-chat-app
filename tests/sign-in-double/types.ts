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
 * What the person does on the authorize page. `down` and `slow` come back like
 * `approve` does, and only the token call that follows behaves differently.
 */
export type DoubleAnswer =
  | { outcome: "approve" | "down" | "slow"; profile: DoubleProfile }
  | { outcome: "cancel" };

export type DoubleOutcome = DoubleAnswer["outcome"];
