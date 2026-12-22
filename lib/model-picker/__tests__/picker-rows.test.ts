import { describe, expect, it } from "vitest";
import type { ChatModel } from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import {
  buildMainList,
  buildOldList,
  buildPickerRows,
  describeOldVersionsEntry,
  getActiveCaret,
  getModelKind,
  nextSortForHeader,
  searchModels,
  sortRows,
} from "@/lib/model-picker/picker-rows";

const makeModel = (id: string, name = id): ChatModel => ({
  id,
  name,
  description: "",
});

const getName = (model: ChatModel): string => model.name;
const idsOf = (rows: { model: ChatModel }[]): string[] =>
  rows.map((row) => row.model.id);

const textModels: ChatModel[] = [
  makeModel("opus-5"),
  makeModel("opus-5.6", "Opus 5.6"),
  makeModel("sonnet-4.6"),
  makeModel("sonnet-5"),
  makeModel("sonnet-5.5", "Sonnet 5.5"),
  makeModel("haiku-5.5"),
  makeModel("deepseek-v4.1-flash-1214"),
];

describe("getModelKind", () => {
  it("tells text, image and video models apart", () => {
    expect(getModelKind("sonnet-5.5")).toBe("text");
    expect(getModelKind("nano-banana-3")).toBe("image");
    expect(getModelKind("seedance-2.5")).toBe("video");
  });
});

describe("buildPickerRows", () => {
  it("keeps input order and marks old models with their successor", () => {
    const rows = buildPickerRows(textModels);

    expect(idsOf(rows)).toEqual(textModels.map((model) => model.id));
    const opusFive = rows[0];
    expect(opusFive.isOld).toBe(true);
    expect(opusFive.successor?.id).toBe("opus-5.6");
    expect(rows[1].isOld).toBe(false);
    expect(rows[1].successor).toBeUndefined();
  });

  it("fills speed and price for text models and leaves image rows empty", () => {
    const [textRow, imageRow] = buildPickerRows([
      makeModel("sonnet-5.5"),
      makeModel("nano-banana-3"),
    ]);

    expect(textRow.speedLevel).not.toBeNull();
    expect(textRow.priceLevel).not.toBeNull();
    expect(textRow.answerSeconds).not.toBeNull();
    expect(imageRow.speedLevel).toBeNull();
    expect(imageRow.priceLevel).toBeNull();
    expect(imageRow.answerSeconds).toBeNull();
  });

  it("keeps a model current when its successor is not available", () => {
    const [row] = buildPickerRows([makeModel("opus-5")]);

    expect(row.isOld).toBe(false);
    expect(row.successor).toBeUndefined();
  });

  it("flags estimated speed", () => {
    const [row] = buildPickerRows([makeModel("grok-4.7")]);

    expect(row.isSpeedEstimated).toBe(true);
  });
});

describe("main and old lists", () => {
  it("excludes old models from the main list in popularity order", () => {
    const main = buildMainList({
      models: textModels,
      kind: "text",
      sort: "popular",
    });

    expect(idsOf(main)).toEqual([
      "sonnet-5.5",
      "opus-5.6",
      "deepseek-v4.1-flash-1214",
      "haiku-5.5",
    ]);
  });

  it("lists old models grouped by their successor, input order within a group", () => {
    const old = buildOldList({
      models: textModels,
      kind: "text",
      sort: "popular",
    });

    expect(idsOf(old)).toEqual(["sonnet-4.6", "sonnet-5", "opus-5"]);
    expect(old.map((row) => row.successor?.id)).toEqual([
      "sonnet-5.5",
      "sonnet-5.5",
      "opus-5.6",
    ]);
  });

  it("puts models missing from the popularity list after listed ones", () => {
    const main = buildMainList({
      models: [
        makeModel("unlisted-b"),
        makeModel("sonnet-5.5"),
        makeModel("unlisted-a"),
      ],
      kind: "text",
      sort: "popular",
    });

    expect(idsOf(main)).toEqual(["sonnet-5.5", "unlisted-b", "unlisted-a"]);
  });

  it("splits the real catalog into 36 current text models", () => {
    const main = buildMainList({
      models: pickableChatModels,
      kind: "text",
      sort: "popular",
    });

    expect(
      main,
      "a current text model is missing from TEXT_MODEL_POPULARITY or MODEL_SUCCESSORS"
    ).toHaveLength(36);
    expect(main.every((row) => !row.isOld)).toBe(true);
  });

  it("gives every old model of the real catalog a successor of the same tab", () => {
    for (const kind of ["text", "image", "video"] as const) {
      const old = buildOldList({
        models: pickableChatModels,
        kind,
        sort: "popular",
      });

      for (const row of old) {
        expect(row.successor).toBeDefined();
        expect(getModelKind(row.successor?.id ?? "")).toBe(kind);
      }
    }
  });

  it("keeps image models in input order whatever the sort", () => {
    const imageModels = [
      makeModel("nano-banana-3"),
      makeModel("flux-3.1-image"),
      makeModel("seedream-5.5"),
    ];

    for (const sort of [
      "popular",
      "fast",
      "slow",
      "cheap",
      "pricey",
    ] as const) {
      const main = buildMainList({ models: imageModels, kind: "image", sort });

      expect(idsOf(main)).toEqual(imageModels.map((model) => model.id));
    }
  });
});

describe("sortRows", () => {
  const rows = buildPickerRows([
    makeModel("opus-5.5"),
    makeModel("haiku-5.5"),
    makeModel("deepseek-v4.1-flash-1017"),
    makeModel("sonnet-5.5"),
  ]);

  it("sorts fast first by time to a typical answer", () => {
    const sorted = sortRows(rows, "fast");
    const seconds = sorted.map((row) => row.answerSeconds ?? 0);

    expect(seconds).toEqual([...seconds].sort((a, b) => a - b));
    expect(sorted[0].model.id).toBe("deepseek-v4.1-flash-1017");
  });

  it("sorts slow first in the reverse direction", () => {
    const sorted = sortRows(rows, "slow");
    const seconds = sorted.map((row) => row.answerSeconds ?? 0);

    expect(seconds).toEqual([...seconds].sort((a, b) => b - a));
  });

  it("sorts cheap first and pricey first by typical answer cost", () => {
    expect(sortRows(rows, "cheap")[0].model.id).toBe("haiku-5.5");
    expect(sortRows(rows, "pricey")[0].model.id).toBe("opus-5.5");
  });

  it("breaks cost ties by popularity, not input order", () => {
    const tiedRows = buildPickerRows([
      makeModel("kimi-k3.1-pro"),
      makeModel("gpt-6.2-sol"),
      makeModel("sonnet-5.5"),
    ]);

    expect(idsOf(sortRows(tiedRows, "cheap"))).toEqual([
      "sonnet-5.5",
      "gpt-6.2-sol",
      "kimi-k3.1-pro",
    ]);
    expect(idsOf(sortRows(tiedRows, "pricey"))).toEqual([
      "sonnet-5.5",
      "gpt-6.2-sol",
      "kimi-k3.1-pro",
    ]);
  });

  it("puts rows without numbers last in popular order", () => {
    const mixed = buildPickerRows([
      makeModel("unlisted-a"),
      makeModel("opus-5.5"),
      makeModel("unlisted-b"),
      makeModel("sonnet-5.5"),
    ]);

    expect(idsOf(sortRows(mixed, "fast")).slice(2)).toEqual([
      "unlisted-a",
      "unlisted-b",
    ]);
  });

  it("does not mutate its input", () => {
    const before = idsOf(rows);

    sortRows(rows, "pricey");

    expect(idsOf(rows)).toEqual(before);
  });
});

describe("sort header", () => {
  it("starts speed at fast and flips fast and slow", () => {
    expect(nextSortForHeader("speed", "popular")).toBe("fast");
    expect(nextSortForHeader("speed", "fast")).toBe("slow");
    expect(nextSortForHeader("speed", "slow")).toBe("fast");
    expect(nextSortForHeader("speed", "cheap")).toBe("fast");
  });

  it("starts price at cheap and flips cheap and pricey", () => {
    expect(nextSortForHeader("price", "popular")).toBe("cheap");
    expect(nextSortForHeader("price", "cheap")).toBe("pricey");
    expect(nextSortForHeader("price", "pricey")).toBe("cheap");
    expect(nextSortForHeader("price", "fast")).toBe("cheap");
  });

  it("reports the active caret of a column", () => {
    expect(getActiveCaret("speed", "slow")).toBe("up");
    expect(getActiveCaret("speed", "fast")).toBe("down");
    expect(getActiveCaret("speed", "cheap")).toBeNull();
    expect(getActiveCaret("price", "cheap")).toBe("up");
    expect(getActiveCaret("price", "pricey")).toBe("down");
    expect(getActiveCaret("price", "popular")).toBeNull();
  });
});

describe("describeOldVersionsEntry", () => {
  it("counts the old models of the tab", () => {
    const entry = describeOldVersionsEntry({
      models: textModels,
      kind: "text",
      selectedId: "sonnet-5.5",
    });

    expect(entry?.count).toBe(3);
    expect(entry?.selectedOldModel).toBeUndefined();
  });

  it("returns the selected model when it is old", () => {
    const entry = describeOldVersionsEntry({
      models: textModels,
      kind: "text",
      selectedId: "opus-5",
    });

    expect(entry?.selectedOldModel?.id).toBe("opus-5");
  });

  it("returns null for a tab without old models", () => {
    const entry = describeOldVersionsEntry({
      models: textModels,
      kind: "video",
      selectedId: "sonnet-5.5",
    });

    expect(entry).toBeNull();
  });
});

describe("late December 2026 media models", () => {
  it.each([
    ["muse-image-2.0", "image"],
    ["seedance-2.6", "video"],
    ["seedance-2.6-flash", "video"],
    ["kling-4.5", "video"],
    ["muse-video-2.0", "video"],
  ])("puts %s on the %s tab", (modelId, kind) => {
    expect(getModelKind(modelId)).toBe(kind);
  });

  it("moves Seedance 2.5 to the old versions once 2.6 is offered", () => {
    const rows = buildPickerRows([
      makeModel("seedance-2.6", "Seedance 2.6"),
      makeModel("seedance-2.5", "Seedance 2.5"),
    ]);

    expect(rows.map((row) => row.isOld)).toEqual([false, true]);
    expect(rows[1].successor?.id).toBe("seedance-2.6");
  });
});

describe("searchModels", () => {
  const models: ChatModel[] = [
    makeModel("nano-banana-3", "Nano Banana 3"),
    makeModel("opus-5", "Opus 5"),
    makeModel("sonnet-5.5", "Sonnet 5.5"),
    makeModel("opus-5.6", "Opus 5.6"),
    makeModel("seedance-2.5", "Seedance 2.5"),
  ];

  it("finds current models first and old models separately", () => {
    const results = searchModels({ models, query: "opus", getName });

    expect(idsOf(results.current)).toEqual(["opus-5.6"]);
    expect(idsOf(results.old)).toEqual(["opus-5"]);
  });

  it("matches case-insensitively", () => {
    const results = searchModels({ models, query: "OPUS", getName });

    expect(idsOf(results.current)).toEqual(["opus-5.6"]);
    expect(idsOf(results.old)).toEqual(["opus-5"]);
  });

  it("trims the query", () => {
    const results = searchModels({
      models: [
        makeModel("seedance-2.5", "Seedance 2.5"),
        makeModel("nano-banana-3", "Nano Banana 3"),
        makeModel("sonnet-5.5", "Sonnet 5.5"),
      ],
      query: "  3 ",
      getName,
    });

    expect(idsOf(results.current)).toEqual(["nano-banana-3"]);
  });

  it("orders kinds as text, image, video whatever the input order", () => {
    const results = searchModels({
      models: [
        makeModel("seedance-2.5", "Model 1"),
        makeModel("nano-banana-3", "Model 2"),
        makeModel("sonnet-5.5", "Model 3"),
      ],
      query: "model",
      getName,
    });

    expect(idsOf(results.current)).toEqual([
      "sonnet-5.5",
      "nano-banana-3",
      "seedance-2.5",
    ]);
  });

  it("searches every kind at once", () => {
    const results = searchModels({ models, query: "5", getName });

    expect(idsOf(results.current)).toEqual([
      "sonnet-5.5",
      "opus-5.6",
      "seedance-2.5",
    ]);
  });

  it("returns nothing for an empty query", () => {
    expect(searchModels({ models, query: "", getName })).toEqual({
      current: [],
      old: [],
    });
    expect(searchModels({ models, query: "   ", getName })).toEqual({
      current: [],
      old: [],
    });
  });

  it("matches the displayed name, not the id", () => {
    const results = searchModels({ models, query: "banana", getName });

    expect(idsOf(results.current)).toEqual(["nano-banana-3"]);
  });
});
