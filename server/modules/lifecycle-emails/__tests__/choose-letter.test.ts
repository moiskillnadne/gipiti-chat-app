import { describe, expect, it } from "vitest";

import type { EmailKind } from "@/server/db/schema";
import {
  chooseLetter,
  isWelcomeDue,
} from "@/server/modules/lifecycle-emails/choose-letter";
import { dedupeKey } from "@/server/modules/lifecycle-emails/dedupe-key";
import type {
  LetterFacts,
  TipKind,
} from "@/server/modules/lifecycle-emails/letter-facts";

/** 11:05 in Moscow. */
const NOW = new Date("2027-03-20T08:05:00Z");

/** A moment `days` Moscow days before today, at the given Moscow time. */
const ago = (days: number, moscowTime = "11:00"): Date =>
  new Date(
    new Date(`2027-03-20T${moscowTime}:00+03:00`).getTime() - days * 86_400_000
  );

const sent = (kind: EmailKind, days: number): LetterFacts["sends"][number] => ({
  kind,
  at: ago(days),
});

const facts = (overrides: Partial<LetterFacts> = {}): LetterFacts => ({
  userId: "user-1",
  isEligible: true,
  isFlagOn: true,
  consentedAt: ago(100),
  isStopped: false,
  seriesStartedAt: null,
  sends: [],
  lowBalanceSince: null,
  balance: { currencyCode: "RUB", totalMinor: 10_000 },
  nextRenewalAt: null,
  lastWroteAt: ago(1),
  ...overrides,
});

/** Balance low since yesterday, letters 2 and 3 long sent. */
const low = (overrides: Partial<LetterFacts> = {}): LetterFacts =>
  facts({
    lowBalanceSince: ago(1),
    balance: { currencyCode: "RUB", totalMinor: 7499 },
    sends: [sent("models", 60), sent("saving", 50)],
    ...overrides,
  });

/** Silent for 18 days, letters 2 and 3 long sent. */
const away = (overrides: Partial<LetterFacts> = {}): LetterFacts =>
  facts({
    lastWroteAt: ago(18, "23:59"),
    sends: [sent("models", 60), sent("saving", 50)],
    ...overrides,
  });

const CASES: [string, LetterFacts, TipKind | null][] = [
  // The base
  ["a subscriber with no welcome gets letter 2", facts(), "models"],
  ["an account that may get no letters", facts({ isEligible: false }), null],
  ["the flag off", facts({ isFlagOn: false }), null],
  ["no consent", facts({ consentedAt: null }), null],
  ["a complaint or a dead address", facts({ isStopped: true }), null],
  [
    "another letter 2 days ago",
    low({ sends: [sent("models", 60), sent("saving", 2)] }),
    null,
  ],
  [
    "another letter 3 days ago, to the minute or not",
    low({
      lowBalanceSince: ago(1),
      sends: [sent("saving", 50), { kind: "models", at: ago(3, "23:59") }],
    }),
    "low_balance",
  ],
  [
    "a welcome still waiting for its turn",
    facts({ seriesStartedAt: ago(5) }),
    null,
  ],
  // Letter 2
  [
    "letter 2: day 2 after the welcome",
    facts({ sends: [sent("welcome", 2)] }),
    null,
  ],
  [
    "letter 2: day 3 after the welcome",
    facts({ sends: [sent("welcome", 3)] }),
    "models",
  ],
  [
    "letter 2: day 3 counts from Moscow midnight",
    facts({ sends: [{ kind: "welcome", at: ago(3, "23:59") }] }),
    "models",
  ],
  [
    "letter 2: one minute past Moscow midnight is the next day",
    facts({ sends: [{ kind: "welcome", at: ago(2, "00:01") }] }),
    null,
  ],
  [
    "letter 2: never the morning of the consent",
    facts({ consentedAt: ago(0, "00:01") }),
    null,
  ],
  [
    "letter 2: the morning after the consent",
    facts({ consentedAt: ago(1, "23:59") }),
    "models",
  ],
  [
    "letter 2: once ever",
    facts({ sends: [sent("models", 300), sent("saving", 200)] }),
    null,
  ],
  // Letter 3
  [
    "letter 3: 6 days after letter 2",
    facts({ sends: [sent("models", 6)] }),
    null,
  ],
  [
    "letter 3: 7 days after letter 2",
    facts({ sends: [sent("models", 7)] }),
    "saving",
  ],
  [
    "letter 3: early, in place of letter 4",
    low({ sends: [sent("welcome", 4)] }),
    "saving",
  ],
  [
    "letter 3: not early for a silent account",
    low({ sends: [sent("welcome", 2)], lastWroteAt: ago(15) }),
    null,
  ],
  [
    "letter 3: once ever",
    facts({ sends: [sent("models", 60), sent("saving", 50)] }),
    null,
  ],
  // Letter 4
  ["letter 4: balance low", low(), "low_balance"],
  [
    "letter 4: balance already back",
    low({ balance: { currencyCode: "RUB", totalMinor: 7500 } }),
    null,
  ],
  ["letter 4: no mark", low({ lowBalanceSince: null }), null],
  [
    "letter 4: letter 3 answered this episode",
    low({
      lowBalanceSince: ago(10),
      sends: [sent("models", 60), sent("saving", 5)],
    }),
    null,
  ],
  [
    "letter 4: one letter 4 per episode",
    low({
      lowBalanceSince: ago(50),
      sends: [sent("saving", 60), sent("low_balance", 40), sent("models", 70)],
    }),
    null,
  ],
  [
    "letter 4: the previous one 30 days ago",
    low({ sends: [...low().sends, sent("low_balance", 30)] }),
    null,
  ],
  [
    "letter 4: the previous one 31 days ago",
    low({ sends: [...low().sends, sent("low_balance", 31)] }),
    "low_balance",
  ],
  ["letter 4: renewal in 3 days", low({ nextRenewalAt: ago(-3) }), null],
  [
    "letter 4: renewal in 4 days",
    low({ nextRenewalAt: ago(-4) }),
    "low_balance",
  ],
  ["letter 4: wrote 14 days ago", low({ lastWroteAt: ago(14) }), "low_balance"],
  ["letter 4: wrote 15 days ago", low({ lastWroteAt: ago(15) }), null],
  ["letter 4: never wrote", low({ lastWroteAt: null }), null],
  [
    "letter 4: not in rubles",
    low({ balance: { currencyCode: "USD", totalMinor: 10 } }),
    null,
  ],
  [
    "letter 4 goes before a due letter 2",
    low({ sends: [sent("saving", 50)] }),
    "low_balance",
  ],
  [
    "letter 3 in place of 4 goes before a due letter 2",
    low({ sends: [] }),
    "saving",
  ],
  // Letter 5
  ["letter 5: 18 days without a message", away(), "win_back"],
  ["letter 5: 17 days", away({ lastWroteAt: ago(17, "00:01") }), null],
  ["letter 5: never wrote", away({ lastWroteAt: null }), null],
  [
    "letter 5: one per break",
    away({
      lastWroteAt: ago(200),
      sends: [...away().sends, sent("win_back", 120)],
    }),
    null,
  ],
  [
    "letter 5: a new break, 90 days after the last",
    away({ sends: [...away().sends, sent("win_back", 90)] }),
    null,
  ],
  [
    "letter 5: a new break, 91 days after the last",
    away({ sends: [...away().sends, sent("win_back", 91)] }),
    "win_back",
  ],
  ["letter 5: letter 3 not sent", away({ sends: [sent("models", 5)] }), null],
  [
    "letter 5: 15 rubles are enough",
    away({ balance: { currencyCode: "RUB", totalMinor: 1500 } }),
    "win_back",
  ],
  [
    "letter 5: less than 15 rubles",
    away({ balance: { currencyCode: "RUB", totalMinor: 1499 } }),
    null,
  ],
  ["letter 5: no balance", away({ balance: null }), null],
];

describe("chooseLetter", () => {
  it.each(CASES)("%s", (_name, accountFacts, expected) => {
    expect(chooseLetter(accountFacts, NOW)).toBe(expected);
  });
});

describe("isWelcomeDue", () => {
  it.each<[string, Partial<LetterFacts>, boolean]>([
    ["a started series", {}, true],
    ["no series", { seriesStartedAt: null }, false],
    ["the flag off", { isFlagOn: false }, false],
    ["a complaint or a dead address", { isStopped: true }, false],
    ["an account that may get no letters", { isEligible: false }, false],
    ["a welcome tried already", { sends: [sent("welcome", 9)] }, false],
    ["no consent, which it does not need", { consentedAt: null }, true],
  ])("%s", (_name, overrides, expected) => {
    const accountFacts = facts({ seriesStartedAt: ago(1), ...overrides });

    expect(isWelcomeDue(accountFacts)).toBe(expected);
  });
});

describe("dedupeKey", () => {
  it("names the episode of letter 4 and the break of letter 5", () => {
    const accountFacts = facts({
      lowBalanceSince: new Date("2027-03-01T10:00:00Z"),
      lastWroteAt: new Date("2027-02-01T10:00:00Z"),
    });

    expect(dedupeKey("saving", accountFacts)).toBe("saving:user-1");
    expect(dedupeKey("low_balance", accountFacts)).toBe(
      "low_balance:user-1:2027-03-01T10:00:00.000Z"
    );
    expect(dedupeKey("win_back", accountFacts)).toBe(
      "win_back:user-1:2027-02-01"
    );
  });
});
