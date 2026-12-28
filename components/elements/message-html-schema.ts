import type { Root, RootContent } from "hast";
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

/** The blog also shows its own usage demos; its renderer checks the URLs. */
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

const FOOTNOTE_ID_PREFIX = "user-content-";

const unprefixIds = (node: Root | RootContent): void => {
  if (node.type === "element") {
    const { id } = node.properties;

    if (typeof id === "string" && id.startsWith(FOOTNOTE_ID_PREFIX)) {
      node.properties.id = id.slice(FOOTNOTE_ID_PREFIX.length);
    }
  }

  if ("children" in node) {
    node.children.forEach(unprefixIds);
  }
};

/**
 * Footnote ids arrive with the prefix the sanitizer adds to every id. Taking
 * it off before the cleaning keeps one prefix, so footnote links still find
 * them.
 */
export const rehypeUnprefixIds = () => unprefixIds;
