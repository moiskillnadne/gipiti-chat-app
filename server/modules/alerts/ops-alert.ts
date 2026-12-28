/** Values an alert may carry: internal ids, codes and numbers, nothing personal. */
export type OpsAlertDetails = Record<
  string,
  string | number | boolean | null | undefined
>;

export type OpsAlert = {
  /** The kind of problem; limits are counted per kind. */
  key: string;
  /** Russian, one line: what happened. */
  title: string;
  /** Russian: whether money is involved and what to look at. */
  message?: string;
  details: OpsAlertDetails;
  /** Tells two cases of one kind apart; without it the kind is sent once an hour. */
  dedupeId?: string;
  /** How long the same case stays quiet after a sent message; an hour if absent. */
  dedupeSeconds?: number;
};
