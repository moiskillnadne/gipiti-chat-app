import { describe, expect, it } from "vitest";

import { EVAL_CASES } from "../cases";
import { findFatalStatus } from "../gateway-errors";
import { toTranscript } from "../run-case";

describe("evaluation cases", () => {
  it("are 47 with unique ids, six of them small talk", () => {
    expect(EVAL_CASES).toHaveLength(47);
    expect(new Set(EVAL_CASES.map(({ id }) => id)).size).toBe(47);
    expect(
      EVAL_CASES.filter(({ category }) => category === "small-talk")
    ).toHaveLength(6);
  });

  it.each(EVAL_CASES)(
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
