import { describe, expect, it } from "vitest";

import { ACCOUNT_CASES, ACCOUNT_HOLDOUT_CASES, EVAL_CASES } from "../cases";
import { findFatalStatus } from "../gateway-errors";
import { toTranscript } from "../run-case";

describe("evaluation cases", () => {
  it("are 48 with unique ids, six of them small talk", () => {
    expect(EVAL_CASES).toHaveLength(48);
    expect(new Set(EVAL_CASES.map(({ id }) => id)).size).toBe(48);
    expect(
      EVAL_CASES.filter(({ category }) => category === "small-talk")
    ).toHaveLength(6);
  });

  it("has 86 account cases, at least 15 expecting nothing", () => {
    expect(ACCOUNT_CASES).toHaveLength(86);
    expect(ACCOUNT_CASES.every(({ scope }) => scope === "account")).toBe(true);
    expect(
      ACCOUNT_CASES.filter(({ expected }) => expected.length === 0).length
    ).toBeGreaterThanOrEqual(15);
    const ids = [...EVAL_CASES, ...ACCOUNT_CASES].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("holds out 21 account cases of both kinds", () => {
    const nothing = ACCOUNT_HOLDOUT_CASES.filter(
      ({ expected }) => expected.length === 0
    );

    expect(ACCOUNT_HOLDOUT_CASES).toHaveLength(21);
    expect(nothing).toHaveLength(10);
    expect(ACCOUNT_CASES).toEqual(
      expect.arrayContaining([...ACCOUNT_HOLDOUT_CASES])
    );
  });

  it.each([...EVAL_CASES, ...ACCOUNT_CASES])(
    "$id reaches the model and names real facts",
    (testCase) => {
      const transcript = toTranscript(testCase);
      const factIds = (testCase.facts ?? []).map(({ id }) => id);

      expect(transcript.hasEnoughUserText).toBe(true);
      expect(transcript.hasMore).toBe(false);
      for (const expectation of testCase.expected) {
        if (expectation.op !== "add") {
          expect(factIds).toContain(expectation.factId);
        }
      }
    }
  );
});

describe("findFatalStatus", () => {
  it.each([
    [401, { statusCode: 401 }],
    [402, { cause: { statusCode: 402 } }],
    [401, { lastError: { statusCode: 401 } }],
    [null, { statusCode: 429 }],
    [null, new Error("boom")],
  ])("reads %s", (status, error) => {
    expect(findFatalStatus(error)).toBe(status);
  });
});
