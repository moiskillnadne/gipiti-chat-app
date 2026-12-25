import { describe, expect, it } from "vitest";
import type { ChatModel } from "@/lib/ai/models";
import { buildHomeList, HOME_MODEL_COUNT } from "@/lib/model-picker/home-list";

const makeModel = (id: string): ChatModel => ({
  id,
  name: id,
  description: "",
});

const idsOf = (rows: { model: ChatModel }[]): string[] =>
  rows.map((row) => row.model.id);

// The text models are listed here in their popularity order.
const models: ChatModel[] = [
  "sonnet-5.5",
  "sonnet-5.6",
  "gpt-6.2-sol",
  "gemini-helium",
  "opus-5.6",
  "haiku-5.5",
  "gpt-6-luna",
  "opus-5",
  "nano-banana-3",
  "grok-imagine-image-2.0",
].map(makeModel);

const popularIds = [
  "sonnet-5.5",
  "sonnet-5.6",
  "gpt-6.2-sol",
  "gemini-helium",
  "opus-5.6",
];

describe("buildHomeList", () => {
  it("keeps the order when the selected model is among the popular ones", () => {
    const rows = buildHomeList({
      models,
      kind: "text",
      selectedId: "gemini-helium",
    });

    expect(idsOf(rows)).toEqual(popularIds);
    expect(rows).toHaveLength(HOME_MODEL_COUNT);
  });

  it("puts a less popular selected model first", () => {
    const rows = buildHomeList({
      models,
      kind: "text",
      selectedId: "gpt-6-luna",
    });

    expect(idsOf(rows)).toEqual(["gpt-6-luna", ...popularIds.slice(0, 4)]);
  });

  it("puts a selected old version first, marked as old", () => {
    const rows = buildHomeList({ models, kind: "text", selectedId: "opus-5" });

    expect(idsOf(rows)).toEqual(["opus-5", ...popularIds.slice(0, 4)]);
    expect(rows[0].isOld).toBe(true);
  });

  it("does not show a selected model of another tab", () => {
    const rows = buildHomeList({
      models,
      kind: "text",
      selectedId: "nano-banana-3",
    });

    expect(idsOf(rows)).toEqual(popularIds);
  });

  it("lists the image models on the image tab", () => {
    const rows = buildHomeList({
      models,
      kind: "image",
      selectedId: "sonnet-5.5",
    });

    expect(idsOf(rows)).toEqual(["nano-banana-3", "grok-imagine-image-2.0"]);
  });
});
