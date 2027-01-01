/**
 * The order of the account deletion page. Every item is a message under
 * `accountDeletion.sections.<id>.<key>`.
 */
export type AccountDeletionSection = {
  id: string;
  list: "steps" | "items" | "paragraphs";
  keys: string[];
};

export const ACCOUNT_DELETION_SECTIONS: AccountDeletionSection[] = [
  { id: "site", list: "steps", keys: ["s1", "s2", "s3", "s4"] },
  { id: "app", list: "steps", keys: ["s1", "s2"] },
  { id: "noAccess", list: "paragraphs", keys: ["p1", "p2", "p3"] },
  { id: "balance", list: "paragraphs", keys: ["p1", "p2"] },
  { id: "when", list: "paragraphs", keys: ["p1", "p2"] },
  { id: "deleted", list: "items", keys: ["d1", "d2", "d3", "d4", "d5"] },
  { id: "kept", list: "items", keys: ["k1", "k2", "k3"] },
];
