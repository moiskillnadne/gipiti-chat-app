import { describe, expect, it } from "vitest";

import {
  type ChatModel,
  chatModels,
  getChatRequestOptions,
  getProviderOptions,
  type ThinkingSetting,
} from "../models";

const TITLE_MODEL_IDS = [
  "fable-5.2",
  "fable-5.1",
  "opus-5.6",
  "opus-5.5",
  "opus-5",
  "sonnet-5.6",
  "sonnet-5.5",
  "sonnet-5",
  "haiku-5.5",
];
const TITLE_HEADERS = {
  "anthropic-beta": "thinking-display-titles-2026-12-01",
};
const TITLE_THINKING = { type: "adaptive", display: "titles" };

/** Every model with no setting and with each value its picker offers. */
const allCases = chatModels.flatMap(({ id, thinkingConfig }: ChatModel) => {
  const settings: (ThinkingSetting | undefined)[] = [undefined];
  if (thinkingConfig?.type === "effort") {
    for (const value of thinkingConfig.values) {
      settings.push({ type: "effort", value: String(value) });
    }
  }
  return settings.map((setting) => ({
    id,
    setting,
    label: setting ? String(setting.value) : "unset",
  }));
});

const titleCases = allCases.filter(({ id }) => TITLE_MODEL_IDS.includes(id));
const otherCases = allCases.filter(({ id }) => !TITLE_MODEL_IDS.includes(id));

describe("getChatRequestOptions", () => {
  it.each(allCases)(
    "changes nothing for $id on $label with the flag off",
    ({ id, setting }) => {
      const options = getChatRequestOptions(id, setting, {
        isThoughtTitlesEnabled: false,
      });

      expect(options).toStrictEqual({
        providerOptions: getProviderOptions(id, setting),
      });
    }
  );

  it.each(otherCases)(
    "changes nothing for $id on $label with the flag on",
    ({ id, setting }) => {
      const options = getChatRequestOptions(id, setting, {
        isThoughtTitlesEnabled: true,
      });

      expect(options).toStrictEqual({
        providerOptions: getProviderOptions(id, setting),
      });
    }
  );

  it.each(titleCases)(
    "asks $id for titles on $label and keeps the effort",
    ({ id, setting }) => {
      const plain = getProviderOptions(id, setting);

      const options = getChatRequestOptions(id, setting, {
        isThoughtTitlesEnabled: true,
      });

      expect(options).toStrictEqual({
        providerOptions: {
          ...plain,
          anthropic: { ...plain.anthropic, thinking: TITLE_THINKING },
        },
        headers: TITLE_HEADERS,
      });
    }
  );

  it("covers all nine models", () => {
    const covered = new Set(titleCases.map(({ id }) => id));

    expect([...covered].sort()).toEqual([...TITLE_MODEL_IDS].sort());
  });

  it.each(["opus-4.8", "sonnet-4.6", "haiku-4.5"])(
    "leaves %s without thinking and without the header",
    (id) => {
      const options = getChatRequestOptions(
        id,
        { type: "effort", value: "high" },
        { isThoughtTitlesEnabled: true }
      );

      expect(options.headers).toBeUndefined();
      expect(options.providerOptions.anthropic).toStrictEqual({
        effort: "high",
      });
    }
  );
});
