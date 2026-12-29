import { beforeEach, describe, expect, it, vi } from "vitest";
import { track } from "@/client/shared/analytics/analytics";
import { reportPromptSubmitted } from "@/client/shared/analytics/landing-events";
import { analyticsEventSchemas } from "@/core/analytics/events";

vi.mock("@/client/shared/analytics/analytics", () => ({ track: vi.fn() }));

const EXAMPLE = "Составь план переезда на две недели";
const OWN_TEXT = "мой паспорт 4012 345678, напиши заявление";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("reportPromptSubmitted", () => {
  it("never puts the typed text into the event", () => {
    // Act
    reportPromptSubmitted({
      text: OWN_TEXT,
      task: "file",
      exampleTexts: [EXAMPLE],
    });

    // Assert
    expect(track).toHaveBeenCalledWith("landing_prompt_submitted", {
      task: "file",
      isEdited: true,
    });
    expect(JSON.stringify(vi.mocked(track).mock.calls)).not.toContain(
      "паспорт"
    );
  });

  it("marks an untouched example as not edited", () => {
    // Act
    reportPromptSubmitted({
      text: EXAMPLE,
      task: "text",
      exampleTexts: [EXAMPLE],
    });

    // Assert
    expect(track).toHaveBeenCalledWith("landing_prompt_submitted", {
      task: "text",
      isEdited: false,
    });
  });

  it("reports nothing for an empty field", () => {
    // Act
    reportPromptSubmitted({ text: "  ", task: "text", exampleTexts: [] });

    // Assert
    expect(track).not.toHaveBeenCalled();
  });

  it("has no room for text in the catalogue", () => {
    // Act
    const parsed = analyticsEventSchemas.landing_prompt_submitted.safeParse({
      task: "text",
      isEdited: true,
      text: OWN_TEXT,
    });

    // Assert
    expect(parsed.success).toBe(false);
  });
});
