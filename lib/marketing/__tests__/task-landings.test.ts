import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import sitemap from "@/app/sitemap";
import { entitlementsByUserType } from "@/lib/ai/entitlements";
import {
  chatModels,
  getMaxSourceImages,
  getModelById,
  supportsAttachments,
  supportsToolCalling,
} from "@/lib/ai/models";
import { findSitePage } from "@/lib/experiments/site-pages";
import { getModelLandingBySlug } from "@/lib/marketing/model-landings";
import {
  isTaskLandingPath,
  taskLandingLinks,
} from "@/lib/marketing/task-landing-links";
import { taskLandings } from "@/lib/marketing/task-landings";
import { taskPageContent } from "@/lib/marketing/task-landings/page-content";
import {
  getTaskPriceNotes,
  getTaskPriceRows,
} from "@/lib/marketing/task-landings/prices";
import {
  buildTaskFaqJsonLd,
  buildTaskMetadata,
} from "@/lib/marketing/task-landings-seo";

// The blog reads its posts with a server-only loader.
vi.mock("@/lib/blog/posts", () => ({
  getSitemapEntries: vi.fn().mockResolvedValue([]),
}));

const availableModelIds = new Set(
  entitlementsByUserType.regular.availableChatModelIds
);

const toUnique = (values: readonly string[]): number => new Set(values).size;

/** The registry ids of the models a page links to. */
const modelIdsOf = (id: string): string[] =>
  (taskLandings.find((landing) => landing.id === id)?.models ?? []).map(
    ({ slug }) => getModelLandingBySlug(slug)?.modelId ?? ""
  );

describe("landings by task", () => {
  it("has a page and a footer link for each of the four tasks", () => {
    expect(taskLandings.map((landing) => landing.path)).toEqual(
      taskLandingLinks.map((link) => link.href)
    );
    for (const { path } of taskLandings) {
      expect(existsSync(join("app/(tasks)", path, "page.tsx"))).toBe(true);
      expect(isTaskLandingPath(path)).toBe(true);
    }
  });

  it("has unique addresses, titles, descriptions and headings", () => {
    for (const key of [
      "id",
      "path",
      "metaTitle",
      "metaDescription",
      "h1",
    ] as const) {
      expect(toUnique(taskLandings.map((landing) => landing[key]))).toBe(
        taskLandings.length
      );
    }
  });

  it("is not part of the test of the public site", () => {
    for (const { path } of taskLandings) {
      expect(findSitePage(path)).toBeNull();
    }
  });

  it.each(taskLandings)("$id links to models the chat offers", (landing) => {
    for (const { slug } of landing.models) {
      const modelLanding = getModelLandingBySlug(slug);

      expect(modelLanding, slug).toBeDefined();
      expect(availableModelIds.has(modelLanding?.modelId ?? ""), slug).toBe(
        true
      );
      expect(
        chatModels.find((model) => model.id === modelLanding?.modelId)
          ?.showInUI,
        slug
      ).toBe(true);
    }
  });

  it.each(taskLandings)(
    "$id suggests only models that take files",
    ({ id }) => {
      for (const modelId of modelIdsOf(id)) {
        expect(supportsAttachments(modelId), modelId).toBe(true);
      }
    }
  );

  it("offers for photos only models that edit them", () => {
    for (const modelId of modelIdsOf("photo")) {
      expect(getMaxSourceImages(modelId), modelId).toBeGreaterThan(0);
    }
  });

  it("offers for animating only video models that take a picture", () => {
    for (const modelId of modelIdsOf("animate")) {
      expect(["optional", "required"], modelId).toContain(
        getModelById(modelId)?.videoGenConfig?.imageInput
      );
    }
  });

  it("offers for presentations only models that call tools", () => {
    for (const modelId of modelIdsOf("presentations")) {
      expect(supportsToolCalling(modelId), modelId).toBe(true);
    }
  });

  it("names Perplexity Sonar as the only text models without presentations", () => {
    const withoutTools = chatModels.filter(
      (model) =>
        availableModelIds.has(model.id) && !supportsToolCalling(model.id)
    );

    expect(withoutTools.every((model) => model.id.startsWith("sonar"))).toBe(
      true
    );
  });

  it.each(taskLandings)("$id shows only renders that exist", (landing) => {
    const { heroMedia, examples } = landing;
    const samples = [
      ...(heroMedia.kind === "pair"
        ? [heroMedia.pair.source, heroMedia.pair.result.sample]
        : []),
      ...(heroMedia.kind === "result" ? [heroMedia.result.sample] : []),
      ...examples.pairs.flatMap((pair) => [pair.source, pair.result.sample]),
      ...examples.results.map((result) => result.sample),
    ];

    for (const sample of samples) {
      expect(existsSync(join("public", sample.src)), sample.src).toBe(true);
      if (sample.video) {
        expect(existsSync(join("public", sample.video.src))).toBe(true);
      }
    }
  });

  it.each(taskLandings)("$id has the FAQ of the page in JSON-LD", (landing) => {
    const jsonLd = buildTaskFaqJsonLd(landing);

    expect(
      jsonLd.mainEntity.map((entry) => ({
        question: entry.name,
        answer: entry.acceptedAnswer.text,
      }))
    ).toEqual(landing.faq);
    expect(toUnique(landing.faq.map((item) => item.question))).toBe(
      landing.faq.length
    );
  });

  it.each(taskLandings)(
    "$id has a canonical address and names the welcome bonus",
    (landing) => {
      expect(buildTaskMetadata(landing).alternates?.canonical).toBe(
        `https://gipiti.ru${landing.path}`
      );
      expect(landing.lead).toContain("50\u00a0₽ на баланс сразу");
    }
  );

  it("is in the sitemap with the date of its copy", async () => {
    const entries = await sitemap();

    for (const { path, updatedAt } of taskLandings) {
      expect(
        entries.find((entry) => entry.url === `https://gipiti.ru${path}`)
          ?.lastModified
      ).toEqual(new Date(updatedAt));
    }
  });
});

describe("prices of the landings by task", () => {
  it("says the welcome bonus covers a clip only when it does", () => {
    const cheap = getTaskPriceRows(["kling-clip"], 80);
    const expensive = getTaskPriceRows(["kling-clip"], 130);

    expect(getTaskPriceNotes(cheap)).toContain(taskPageContent.welcomeClipNote);
    expect(getTaskPriceNotes(expensive)).not.toContain(
      taskPageContent.welcomeClipNote
    );
  });

  it.each([
    ["the gate asks for more than the bonus", 95],
    ["no rate is known", null],
  ])("hides that note when %s", (_, usdRubRate) => {
    const rows = getTaskPriceRows(["kling-clip"], usdRubRate);

    expect(getTaskPriceNotes(rows)).not.toContain(
      taskPageContent.welcomeClipNote
    );
  });

  it("says nothing under a page without prices", () => {
    expect(getTaskPriceNotes(getTaskPriceRows([], 80))).toEqual([]);
  });
});
