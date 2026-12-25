import { describe, expect, it } from "vitest";

import { selectTranscript } from "@/server/modules/memory/select-transcript";
import { EVAL_CASES } from "../cases";
import { findFatalStatus } from "../gateway-errors";
import { toStoredMessages } from "../run-case";

describe("evaluation cases", () => {
  it("are 40 with unique ids, six of them small talk", () => {
    expect(EVAL_CASES).toHaveLength(40);
    expect(new Set(EVAL_CASES.map(({ id }) => id)).size).toBe(40);
    expect(
      EVAL_CASES.filter(({ category }) => category === "small-talk")
    ).toHaveLength(6);
  });

  it.each(EVAL_CASES)(
    "$id reaches the model and names real facts",
    (testCase) => {
      const transcript = selectTranscript({
        messages: toStoredMessages(testCase),
        processedThrough: null,
        readFrom: null,
      });
      const refs = (testCase.facts ?? []).map((_, index) => `f${index + 1}`);

      expect(transcript.hasEnoughUserText).toBe(true);
      expect(transcript.hasMore).toBe(false);
      for (const expectation of testCase.expected) {
        if (expectation.op !== "add") {
          expect(refs).toContain(expectation.factId);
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
