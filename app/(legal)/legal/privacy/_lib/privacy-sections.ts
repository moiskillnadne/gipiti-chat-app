/**
 * The order of the privacy policy's sections and of the parts inside each, read
 * by both versions of the page. Every key is a message under
 * `legal.privacy.sections.<id>.<key>`.
 */
export type PrivacyRow = { label: string; value: string; isEmail?: boolean };

export type PrivacyBlock =
  | { type: "paragraph"; key: string }
  | { type: "subheading"; key: string }
  | { type: "list"; keys: string[] }
  | { type: "rows"; rows: PrivacyRow[] };

export type PrivacySection = { id: string; blocks: PrivacyBlock[] };

const paragraphs = (...keys: string[]): PrivacyBlock[] =>
  keys.map((key) => ({ type: "paragraph", key }));

const list = (...keys: string[]): PrivacyBlock => ({ type: "list", keys });

const numbered = (prefix: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

export const PRIVACY_SECTIONS: PrivacySection[] = [
  { id: "general", blocks: paragraphs("p1", "p2", "p3") },
  {
    id: "controller",
    blocks: [
      {
        type: "rows",
        rows: [
          { label: "name", value: "nameValue" },
          { label: "inn", value: "innValue" },
          { label: "address", value: "addressValue" },
          { label: "email", value: "emailValue", isEmail: true },
        ],
      },
    ],
  },
  {
    id: "dataCollected",
    blocks: [
      ...paragraphs("intro"),
      list(...numbered("d", 15)),
      { type: "subheading", key: "signInTitle" },
      ...paragraphs(...numbered("signIn", 4)),
      { type: "subheading", key: "appTitle" },
      ...paragraphs(...numbered("app", 7)),
    ],
  },
  {
    id: "purpose",
    blocks: [
      ...paragraphs("intro"),
      list(...numbered("p", 10)),
      ...paragraphs("memoryNote", "chatSearchNote", "emailsNote"),
    ],
  },
  {
    id: "legalBasis",
    blocks: [...paragraphs("p1"), list(...numbered("b", 3))],
  },
  {
    id: "thirdParty",
    blocks: [
      ...paragraphs("p1"),
      list("t1", "t2", "t4", "t5", "t6", "t7", "t8", "t9", "t10", "t3"),
      ...paragraphs("models", "chatSearch", "p2", "referral"),
    ],
  },
  {
    id: "integrations",
    blocks: [
      ...paragraphs("p1", "intro"),
      list(...numbered("d", 4)),
      ...paragraphs("p2", "p3", "p4", "p8", "p5", "p6", "p7"),
      { type: "subheading", key: "googleTitle" },
      ...paragraphs("g1", "g2"),
    ],
  },
  {
    id: "userRights",
    blocks: [
      ...paragraphs("intro"),
      list(...numbered("r", 5)),
      ...paragraphs("memory", "chatSearch", "emails", "contact"),
    ],
  },
  {
    id: "security",
    blocks: [...paragraphs("p1"), list(...numbered("s", 5))],
  },
  {
    id: "cookies",
    blocks: paragraphs(
      "p1",
      "analytics",
      "visits",
      "referral",
      "device",
      "signIn",
      "p2"
    ),
  },
  {
    id: "retention",
    blocks: paragraphs(
      "p1",
      "p6",
      "p7",
      "p8",
      "p9",
      "p3",
      "p12",
      "p13",
      "p4",
      "p5",
      "p10",
      "p11",
      "p2"
    ),
  },
  { id: "changes", blocks: paragraphs("p1", "p2") },
];
