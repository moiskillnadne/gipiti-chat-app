/**
 * The order of the offer's sections and of the parts inside each. Every part
 * is a message under `legal.offer.sections.<id>.<part>`: a part whose key
 * starts with `h` is a subheading, any other part is a numbered clause whose
 * text already starts with its number.
 */
export type OfferSection = {
  id: string;
  parts: string[];
};

const clauses = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `c${index + 1}`);

export const OFFER_SECTIONS: OfferSection[] = [
  { id: "general", parts: clauses(4) },
  { id: "definitions", parts: clauses(11) },
  { id: "subject", parts: clauses(4) },
  { id: "acceptance", parts: clauses(4) },
  { id: "payment", parts: clauses(8) },
  { id: "subscription", parts: clauses(6) },
  { id: "api", parts: clauses(9) },
  { id: "refund", parts: clauses(5) },
  { id: "rules", parts: clauses(4) },
  {
    id: "rights",
    parts: [
      "h1",
      "c1",
      "c2",
      "c3",
      "c4",
      "c5",
      "h2",
      "c6",
      "c7",
      "c8",
      "h3",
      "c9",
      "c10",
      "c11",
      "c12",
      "h4",
      "c13",
      "c14",
      "c15",
    ],
  },
  { id: "liability", parts: clauses(6) },
  { id: "property", parts: clauses(2) },
  { id: "termination", parts: clauses(4) },
  { id: "disputes", parts: clauses(2) },
  { id: "topupTerm", parts: clauses(5) },
  { id: "memory", parts: clauses(12) },
  { id: "referral", parts: clauses(11) },
  { id: "final", parts: clauses(3) },
];

export const isSubheading = (part: string): boolean => part.startsWith("h");
