const FAILURE_REASONS = [
  "expired",
  "declined",
  "missing_permissions",
  "service_unavailable",
] as const;

type FailureReason = (typeof FAILURE_REASONS)[number];

/** What to say to a user who has just come back from a consent screen. */
export type ConnectionNotice =
  | { kind: "connected"; provider: string }
  | { kind: "failed"; reason: FailureReason };

type SearchParams = Record<string, string | string[] | undefined>;

export const readConnectionNotice = ({
  connected,
  failed,
}: SearchParams): ConnectionNotice | null => {
  if (typeof connected === "string") {
    return { kind: "connected", provider: connected };
  }
  const reason = FAILURE_REASONS.find((known) => known === failed);

  return reason ? { kind: "failed", reason } : null;
};
