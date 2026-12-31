import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { chatModels } from "../../ai/models";
import { modelLandings } from "../model-landings";
import type {
  LandingMediaSample,
  MediaModelLanding,
} from "../model-landings/types";
import { catalogModels, catalogSections } from "../models-catalog";

const landingBySlug = new Map(
  modelLandings.map((landing) => [landing.slug, landing])
);
const sectionSlugs = new Set(catalogSections.map((section) => section.slug));
const modelById = new Map(chatModels.map((model) => [model.id, model]));

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Resolved from the repo root so the test keeps working when it moves.
const PUBLIC_DIR = join(process.cwd(), "public");

const imageLandings = modelLandings.filter(
  (landing): landing is MediaModelLanding => landing.kind === "image"
);

/** Hero render plus one per audience tile — every frame an image landing shows. */
const samplesOf = (
  landing: MediaModelLanding
): (LandingMediaSample | undefined)[] => [
  landing.heroMedia.sample,
  ...landing.audience.map((card) => card.sample),
];

const shippedSamplesOf = (landing: MediaModelLanding): LandingMediaSample[] =>
  samplesOf(landing).filter(
    (sample): sample is LandingMediaSample => sample !== undefined
  );

/** Every sample of every landing (hero and audience tiles), image or video. */
const allSamples = (): { slug: string; sample: LandingMediaSample }[] =>
  modelLandings.flatMap((landing) =>
    landing.kind === "text"
      ? []
      : [landing.heroMedia.sample, ...landing.audience.map((c) => c.sample)]
          .filter(
            (sample): sample is LandingMediaSample => sample !== undefined
          )
          .map((sample) => ({ slug: landing.slug, sample }))
  );

/** Problems with a video sample: poster/clip location, format, missing files. */
const videoSampleProblems = (
  slug: string,
  sample: LandingMediaSample,
  fileExists: (publicPath: string) => boolean
): string[] => {
  if (!sample.video) {
    return [];
  }
  const problems: string[] = [];
  const posterPattern = new RegExp(
    `^/images/model-landings/${slug}/[\\w-]+\\.webp$`
  );
  const clipPattern = new RegExp(
    `^/videos/model-landings/${slug}/[\\w-]+\\.mp4$`
  );
  if (!posterPattern.test(sample.src)) {
    problems.push(
      `poster is not a webp under the landing's folder: ${sample.src}`
    );
  }
  if (!clipPattern.test(sample.video.src)) {
    problems.push(
      `clip is not an mp4 under the landing's folder: ${sample.video.src}`
    );
  }
  for (const path of [sample.src, sample.video.src]) {
    if (!fileExists(path)) {
      problems.push(`missing asset: ${path}`);
    }
  }
  return problems;
};

describe("videoSampleProblems", () => {
  const exists = () => true;
  const good: LandingMediaSample = {
    src: "/images/model-landings/vid/a.webp",
    alt: "x",
    width: 16,
    height: 9,
    video: { src: "/videos/model-landings/vid/a.mp4", type: "video/mp4" },
  };

  it("accepts a well-formed entry and ignores image samples", () => {
    expect(videoSampleProblems("vid", good, exists)).toEqual([]);
    expect(
      videoSampleProblems("vid", { ...good, video: undefined }, () => false)
    ).toEqual([]);
  });

  it("flags a wrong poster, a wrong clip and missing files", () => {
    const bad: LandingMediaSample = {
      ...good,
      src: "/images/model-landings/other/a.png",
      video: { src: "/videos/hero/a.webm", type: "video/mp4" },
    };

    expect(videoSampleProblems("vid", bad, () => false)).toHaveLength(4);
  });
});

describe("model landings", () => {
  it("covers every model in the public catalog", () => {
    const landingModelIds = new Set(
      modelLandings.map((landing) => landing.modelId)
    );
    const uncovered = catalogModels
      .filter((model) => !landingModelIds.has(model.modelId))
      .map((model) => model.modelId);

    expect(uncovered).toEqual([]);
  });

  it("keeps slugs unique and distinct from category pages", () => {
    expect(landingBySlug.size).toBe(modelLandings.length);

    const collisions = modelLandings
      .filter((landing) => sectionSlugs.has(landing.slug))
      .map((landing) => landing.slug);

    expect(collisions).toEqual([]);
  });

  it("only references models that exist and are visible in the UI", () => {
    for (const landing of modelLandings) {
      const model = modelById.get(landing.modelId);

      expect(model, `unknown model id: ${landing.modelId}`).toBeDefined();
      expect(model?.showInUI, `hidden model: ${landing.modelId}`).not.toBe(
        false
      );
    }
  });

  it("matches the landing kind to the model capabilities", () => {
    for (const landing of modelLandings) {
      const capabilities = modelById.get(landing.modelId)?.capabilities;

      if (landing.kind === "image") {
        expect(
          capabilities?.imageGeneration,
          `${landing.modelId} is not an image model`
        ).toBe(true);
      }

      if (landing.kind === "video") {
        expect(
          capabilities?.videoGeneration,
          `${landing.modelId} is not a video model`
        ).toBe(true);
      }

      if (landing.kind === "text") {
        expect(
          capabilities?.imageGeneration ?? capabilities?.videoGeneration,
          `${landing.modelId} generates media, not text`
        ).toBeFalsy();
      }
    }
  });

  it("fills every frame of an image landing with a shipped render", () => {
    for (const landing of imageLandings) {
      const missing = samplesOf(landing).filter((sample) => !sample);

      expect(missing, `${landing.slug} has an empty result frame`).toEqual([]);
    }
  });

  it("points every sample at a file under the landing's own folder", () => {
    for (const landing of imageLandings) {
      for (const { src } of shippedSamplesOf(landing)) {
        expect(src, `${landing.slug} sample is filed elsewhere`).toMatch(
          new RegExp(`^/images/model-landings/${landing.slug}/[\\w-]+\\.webp$`)
        );
        expect(existsSync(join(PUBLIC_DIR, src)), `missing asset: ${src}`).toBe(
          true
        );
      }
    }
  });

  it("ships every video sample with a webp poster and existing files", () => {
    for (const { slug, sample } of allSamples()) {
      const problems = videoSampleProblems(slug, sample, (path) =>
        existsSync(join(PUBLIC_DIR, path))
      );

      expect(problems, `${slug} has a bad video sample`).toEqual([]);
    }
  });

  it("never shows one model's render on another model's landing", () => {
    const sources = imageLandings.flatMap((landing) =>
      shippedSamplesOf(landing).map((sample) => sample.src)
    );

    expect(new Set(sources).size).toBe(sources.length);
  });

  it("cross-links only to pages that exist, never to itself", () => {
    for (const landing of modelLandings) {
      for (const chip of landing.otherModels) {
        const slug = chip.href.replace("/models/", "");

        expect(
          landingBySlug.has(slug) || sectionSlugs.has(slug),
          `${landing.slug} links to missing page: ${chip.href}`
        ).toBe(true);
        expect(slug, `${landing.slug} links to itself`).not.toBe(landing.slug);
      }
    }
  });

  it("keeps FAQ questions unique within each landing", () => {
    for (const landing of modelLandings) {
      const questions = landing.faq.map((item) => item.question);

      expect(
        new Set(questions).size,
        `${landing.slug} repeats a FAQ question`
      ).toBe(questions.length);
    }
  });
});

describe("model landing dates", () => {
  it("gives every landing a real date that is not in the future", () => {
    const today = new Date().toISOString().slice(0, 10);
    // Dates are written in Moscow time, ahead of UTC.
    const tomorrow = new Date(Date.parse(today) + 86_400_000)
      .toISOString()
      .slice(0, 10);

    const invalid = modelLandings.filter(({ updatedAt }) => {
      const parsed = new Date(updatedAt);
      return (
        !ISO_DATE_PATTERN.test(updatedAt) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== updatedAt ||
        updatedAt > tomorrow
      );
    });

    expect(invalid.map((landing) => landing.slug)).toEqual([]);
  });
});
