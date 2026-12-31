/**
 * Types for per-model landing pages under /models/{slug}.
 *
 * Landings mirror the "Model Landing - Text Model" Claude Design template:
 * each one is keyed to a real model id from `lib/ai/models.ts` and rendered by
 * `components/models/landing/*`. Copy is hardcoded Russian, matching the rest
 * of the marketing surface (see `models-catalog.ts`).
 *
 * Image and video models reuse the same page skeleton but swap the hero
 * mockup and the result tiles — see `LandingHeroMedia` and `ModelLanding`.
 */

/** Which surface the model produces — drives the hero mockup and section copy. */
export type LandingKind = "text" | "image" | "video";

export type ModelLandingAccent =
  | "indigo"
  | "emerald"
  | "warm"
  | "rose"
  | "sky"
  | "teal"
  | "violet"
  | "blue";

export type LandingBenefitIcon =
  | "sparkles"
  | "file-text"
  | "code"
  | "zap"
  | "pen"
  | "scale"
  | "wallet"
  | "shield"
  | "search"
  | "globe"
  | "image"
  | "video"
  | "wand"
  | "layers"
  | "ratio"
  | "volume"
  | "download"
  | "palette";

export type LandingBenefit = {
  icon: LandingBenefitIcon;
  title: string;
  text: string;
};

export type LandingStep = {
  title: string;
  text: string;
};

/**
 * A real render shipped with an image or video landing, shown inside the
 * result frame.
 *
 * Assets are produced by the model the landing is about — the caption next to
 * them describes what was asked, so a sample must not be reused across models.
 * The intrinsic size is stored because audience tiles keep the render's own
 * proportions.
 *
 * `src` is always a webp under `public/images/model-landings/{slug}/`. For an
 * image landing it is the render. For a video landing `src`, `width`, `height`
 * and `alt` describe the POSTER (a frame of the clip, same proportions) and
 * `video` points at the clip under `public/videos/model-landings/{slug}/`.
 * Clips get no long-lived cache header (default revalidation), so replacing a
 * file in place is safe; still prefer a new filename when content changes.
 *
 * @example
 * {
 *   src: "/images/model-landings/some-video/hero.webp",
 *   alt: "Кадр из ролика: …",
 *   width: 1280,
 *   height: 720,
 *   video: { src: "/videos/model-landings/some-video/hero.mp4", type: "video/mp4" },
 * }
 */
export type LandingMediaSample = {
  src: string;
  /** Describes the render itself — the page has no other text for it. */
  alt: string;
  width: number;
  height: number;
  /** Short muted clip played in the frame; `src` stays its poster. */
  video?: { src: string; type: "video/mp4" };
};

/**
 * Chat snippets support `**bold**` emphasis, parsed by `parseEmphasis`.
 *
 * On image and video landings `aiReply` is the caption laid over the mock
 * result tile instead of a reply bubble, and `sample` fills the tile with a
 * real render where one exists.
 */
export type LandingAudienceCard = {
  title: string;
  text: string;
  userMessage: string;
  aiReply: string;
  sample?: LandingMediaSample;
};

export type LandingFaqItem = {
  question: string;
  answer: string;
};

export type LandingModelChip = {
  name: string;
  tag: string;
  href: string;
};

export type LandingHeroChat = {
  userMessage: string;
  aiIntro: string;
  aiBullets: string[];
};

/** Shape of the hero result frame; wider ratios are rendered as 16:9. */
export type LandingMediaAspect = "16:9" | "3:2" | "1:1" | "3:4" | "9:16";

/**
 * Hero mockup for image and video landings: a prompt plus a result frame.
 *
 * When `sample` is set, `aspect` must match the render's proportions — the
 * frame is what crops it.
 */
export type LandingHeroMedia = {
  userMessage: string;
  /** Model's line above the frame; supports `**bold**`. */
  aiIntro: string;
  aspect: LandingMediaAspect;
  /** Scene description laid over the frame. */
  resultCaption: string;
  /** Meta line under the frame, e.g. "2K · 16:9 · 12 сек". */
  resultMeta: string;
  sample?: LandingMediaSample;
};

type ModelLandingBase = {
  /** Path segment of the landing page: /models/{slug} */
  slug: string;
  /**
   * `YYYY-MM-DD` of the last change of the page's copy. The sitemap reports it
   * as `lastModified` and IndexNow submits the page on it, so bump it with
   * every edit of the copy.
   */
  updatedAt: string;
  /** Model id from `lib/ai/models.ts` */
  modelId: string;
  name: string;
  vendor: string;
  accent: ModelLandingAccent;
  badge: string;
  h1Top: string;
  h1Gradient: string;
  sub: string;
  ctaMain: string;
  metaTitle: string;
  metaDescription: string;
  benefits: LandingBenefit[];
  steps: LandingStep[];
  audience: LandingAudienceCard[];
  faq: LandingFaqItem[];
  otherModels: LandingModelChip[];
};

export type TextModelLanding = ModelLandingBase & {
  kind: "text";
  heroChat: LandingHeroChat;
};

export type MediaModelLanding = ModelLandingBase & {
  kind: "image" | "video";
  heroMedia: LandingHeroMedia;
};

export type ModelLanding = TextModelLanding | MediaModelLanding;
