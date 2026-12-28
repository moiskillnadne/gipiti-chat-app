import { defaultSchema, type Options } from "rehype-sanitize";

/**
 * The HTML a message may contain. Built on the GitHub schema of
 * `rehype-sanitize`, which keeps no `style` attribute, no event handler and no
 * form, frame or embedded content.
 */

/** Plain formatting the base schema leaves out. */
const EXTRA_TAG_NAMES = [
  "abbr",
  "caption",
  "figcaption",
  "figure",
  "mark",
  "small",
  "u",
];

/** They load a file by `srcset`, which skips the image component. */
const REMOVED_TAG_NAMES = new Set(["picture", "source"]);

/** Removed together with their content, which is not text of the message. */
const STRIPPED_TAG_NAMES = [
  "iframe",
  "noscript",
  "script",
  "style",
  "svg",
  "template",
  // Reasoning a model wrote into its answer.
  "think",
];

export const MESSAGE_HTML_SCHEMA: Options = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []).filter(
      (tagName) => !REMOVED_TAG_NAMES.has(tagName)
    ),
    ...EXTRA_TAG_NAMES,
  ],
  strip: STRIPPED_TAG_NAMES,
};

/** The blog also shows its own usage demos; `ArticleVideo` checks the URLs. */
export const ARTICLE_HTML_SCHEMA: Options = {
  ...MESSAGE_HTML_SCHEMA,
  tagNames: [...(MESSAGE_HTML_SCHEMA.tagNames ?? []), "video"],
  attributes: {
    ...MESSAGE_HTML_SCHEMA.attributes,
    video: ["src", "poster"],
  },
  protocols: {
    ...MESSAGE_HTML_SCHEMA.protocols,
    poster: ["http", "https"],
  },
};
