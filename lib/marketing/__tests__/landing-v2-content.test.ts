import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { homeFaqItems } from "@/lib/marketing/landing-content";
import { buildFaqJsonLd } from "../home-json-ld";
import {
  landingV2Developers,
  landingV2Examples,
  landingV2Faq,
  landingV2Models,
  landingV2More,
  landingV2Tasks,
  landingV2TasksSection,
} from "../landing-v2-content";
import {
  catalogModelCountFloor,
  catalogProviderCount,
} from "../models-catalog";

const pickableIds = new Set(pickableChatModels.map((model) => model.id));

const listedModels = landingV2Models.columns.flatMap((column) => column.models);

const referencedModelIds = [
  ...landingV2Tasks.map((task) => task.modelId),
  ...listedModels.map((model) => model.modelId),
  landingV2TasksSection.contract.repeat.modelId,
  landingV2TasksSection.picture.repeat.modelId,
  landingV2TasksSection.clip.repeat.modelId,
  landingV2TasksSection.letter.repeat.modelId,
  landingV2TasksSection.search.repeat.modelId,
];

const mediaPaths = [
  landingV2Examples.window.image.src,
  landingV2Examples.window.image.phoneSrc,
  landingV2Examples.window.video.src,
  landingV2Examples.window.video.poster,
  landingV2Examples.tasks.picture.src,
  landingV2Examples.tasks.clip.src,
  landingV2Examples.tasks.clip.poster,
  landingV2More.photo.before.src,
  landingV2More.photo.after.src,
  ...listedModels.flatMap((model) => (model.image ? [model.image] : [])),
];

describe("landing v2 content", () => {
  it("takes the maker and model counts from the catalog", () => {
    expect(landingV2Developers.restDesktop).toBe(catalogProviderCount - 4);
    expect(landingV2Developers.restMobile).toBe(catalogProviderCount - 3);
    expect(landingV2Developers.tail).toContain(String(catalogModelCountFloor));
  });

  it("names only models the chat's picker offers", () => {
    const missing = referencedModelIds.filter(
      (modelId) => !pickableIds.has(modelId)
    );

    expect(missing).toEqual([]);
  });

  it("points at media files that exist", () => {
    const missing = mediaPaths.filter(
      (path) => !existsSync(resolve(__dirname, `../../../public${path}`))
    );

    expect(missing).toEqual([]);
  });

  it("states in the FAQ structured data exactly the visible questions", () => {
    const { mainEntity } = buildFaqJsonLd(landingV2Faq.items);

    expect(
      mainEntity.map((entry) => ({
        question: entry.name,
        answer: entry.acceptedAnswer.text,
      }))
    ).toEqual(
      landingV2Faq.items.map(({ question, answer }) => ({ question, answer }))
    );
  });

  it("offers SBP for top-ups only", () => {
    const answers = landingV2Faq.items
      .map((item) => item.answer)
      .filter((answer) => answer.includes("СБП"));

    expect(answers).toEqual([
      expect.stringContaining("СБП доступна только для пополнения"),
    ]);
  });
});

const EVENT_ID_PATTERN = /^[a-z][a-z0-9_]*$/;

describe("the ids of the home page's analytics events", () => {
  const isId = (id: string): boolean => EVENT_ID_PATTERN.test(id);
  const repeatIds = [
    landingV2TasksSection.contract.repeat.id,
    landingV2TasksSection.picture.repeat.id,
    landingV2TasksSection.clip.repeat.id,
    landingV2TasksSection.letter.repeat.id,
    landingV2TasksSection.search.repeat.id,
  ];

  it.each([
    ["tasks and examples", [...landingV2Tasks.map((t) => t.id), ...repeatIds]],
    ["the new page's questions", landingV2Faq.items.map((item) => item.id)],
    ["the old page's questions", homeFaqItems.map((item) => item.id)],
  ])("are unique and fit the catalogue for %s", (_label, ids) => {
    // Act / Assert
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(isId)).toBe(true);
  });
});
