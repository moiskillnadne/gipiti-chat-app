import { describe, expect, it } from "vitest";

import {
  DEFAULT_CHAT_MODEL,
  getModelById,
  type ImageGenSetting,
  type ThinkingSetting,
  validateImageGenSetting,
  validateThinkingSetting,
  validateVideoGenSetting,
} from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { messages } from "@/lib/i18n/dictionary";
import { createTranslator } from "@/lib/i18n/format";
import { buildHomeList } from "@/lib/model-picker/home-list";
import { toModelListDto } from "@/server/api/v1/_mappers/model";
import { modelListSchema } from "@/server/api/v1/_schemas/model";

const list = toModelListDto({
  models: pickableChatModels,
  defaultModelId: DEFAULT_CHAT_MODEL,
  texts: {
    model: createTranslator(messages, "modelList"),
    input: createTranslator(messages, "chat.input"),
    setting: createTranslator(messages, "imageGenSetting"),
  },
});

const CYRILLIC_OR_DIGIT = /[а-яё0-9]/i;

describe("toModelListDto over the registry", () => {
  it("gives a valid DTO for every pickable model", () => {
    expect(() => modelListSchema.parse(list)).not.toThrow();
    expect(list.items.map(({ id }) => id).sort()).toEqual(
      pickableChatModels.map(({ id }) => id).sort()
    );
  });

  it.each(["text", "image", "video"] as const)(
    "ranks the popular %s models as the picker's first screen lists them",
    (kind) => {
      const ranked = list.items
        .filter((model) => model.kind === kind && model.popularRank !== null)
        .sort((a, b) => (a.popularRank as number) - (b.popularRank as number));

      const homeRows = buildHomeList({
        models: pickableChatModels,
        kind,
        selectedId: DEFAULT_CHAT_MODEL,
      });

      expect(ranked.map(({ id }) => id)).toEqual(
        homeRows.map(({ model }) => model.id)
      );
      expect(ranked.map(({ popularRank }) => popularRank)).toEqual(
        homeRows.map((_row, rank) => rank)
      );
    }
  );

  it("orders the items by tab, current models before old versions", () => {
    const groups = list.items.map(
      ({ kind, successorId }) =>
        ["text", "image", "video"].indexOf(kind) * 2 + (successorId ? 1 : 0)
    );

    expect(groups).toEqual([...groups].sort((a, b) => a - b));
  });

  it("offers only thinking settings the turn keeps as they are", () => {
    for (const { id, thinking } of list.items) {
      if (!thinking) {
        continue;
      }
      const settings = [
        thinking.defaultSetting,
        ...thinking.options.map(({ setting }) => setting),
      ] as ThinkingSetting[];
      for (const setting of settings) {
        expect(validateThinkingSetting(id, setting), id).toEqual(setting);
      }
    }
  });

  it("offers only picture and video values the turn accepts", () => {
    for (const model of list.items) {
      for (const { key, values, defaultValue } of model.mediaSettings) {
        expect(values.map(({ value }) => value)).toContain(defaultValue);
        for (const { value } of values) {
          const setting = { [key]: value } as ImageGenSetting;
          const validated = model.capabilities.imageGeneration
            ? validateImageGenSetting(model.id, setting)
            : validateVideoGenSetting(model.id, setting);

          expect(validated, `${model.id} ${key}`).toMatchObject(setting);
        }
      }
    }
  });

  it("names every level and value in Russian", () => {
    for (const { thinking, mediaSettings } of list.items) {
      const labels = [
        ...(thinking?.options.flatMap((option) => [
          option.label,
          option.description,
        ]) ?? []),
        ...mediaSettings.flatMap(({ title, values }) => [
          title,
          ...values.map(({ label }) => label),
        ]),
      ];
      for (const label of labels) {
        expect(label).toMatch(CYRILLIC_OR_DIGIT);
      }
    }
  });

  it("points an old model at a current one of the list", () => {
    const byId = new Map(list.items.map((model) => [model.id, model]));
    const old = list.items.filter(({ successorId }) => successorId);

    expect(old.length).toBeGreaterThan(0);
    for (const { successorId } of old) {
      expect(byId.get(successorId as string)?.successorId).toBeNull();
    }
  });

  it("gives a chat model without tool calling no pictures to work from", () => {
    const chatOnly = list.items.filter(
      ({ capabilities }) =>
        !(capabilities.toolCalling || capabilities.imageGeneration) &&
        !capabilities.videoGeneration
    );

    expect(chatOnly.length).toBeGreaterThan(0);
    for (const { maxSourceImages } of chatOnly) {
      expect(maxSourceImages).toBe(0);
    }
  });

  it("rates text models only, and offers no PDF without attachments", () => {
    for (const model of list.items) {
      const isMedia =
        model.capabilities.imageGeneration ||
        model.capabilities.videoGeneration;
      expect(model.speedLevel === null, model.id).toBe(isMedia);
      expect(model.priceLevel === null, model.id).toBe(isMedia);
      if (!model.capabilities.attachments) {
        expect(model.capabilities.pdfInput).toBe(false);
        expect(model.maxSourceImages).toBe(0);
      }
      expect(model.videoImageInput).toBe(
        getModelById(model.id)?.videoGenConfig?.imageInput ?? null
      );
    }
  });
});
