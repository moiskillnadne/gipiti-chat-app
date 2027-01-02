import { describe, expect, it, vi } from "vitest";

import { ONBOARDING_QUIZ_KEY } from "@/lib/quiz/types";
import { getQuizDefinition } from "@/server/modules/quiz/registry";

vi.mock("server-only", () => ({}));

describe("getQuizDefinition", () => {
  it("finds a registered quiz", () => {
    // Act
    const definition = getQuizDefinition(ONBOARDING_QUIZ_KEY);

    // Assert
    expect(definition?.bonusMajorUnits).toBeGreaterThan(0);
  });

  it.each(["constructor", "toString", "hasOwnProperty", "__proto__", "nope"])(
    "finds nothing for the key %s",
    (key) => {
      // Act / Assert
      expect(getQuizDefinition(key)).toBeUndefined();
    }
  );
});

describe("the onboarding answers", () => {
  const answers = {
    sphere: "it",
    purpose: ["work", "study", "personal", "explore"],
    create: ["text", "image", "code", "video"],
    models: ["gpt", "claude", "gemini", "grok"],
    level: 3,
    contacts: "@name",
  };
  const schema = getQuizDefinition(ONBOARDING_QUIZ_KEY)?.schema;

  it("takes every option of every list", () => {
    expect(schema?.safeParse(answers).success).toBe(true);
  });

  it.each(["purpose", "create", "models"])(
    "refuses more values of %s than it has options",
    (question) => {
      // Act
      const result = schema?.safeParse({
        ...answers,
        [question]: Array.from({ length: 6 }, () => 0),
      });

      // Assert: one issue, so the values were not read
      expect(result?.error?.issues).toHaveLength(1);
    }
  );
});
