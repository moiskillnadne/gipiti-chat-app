import { bundledLanguages, createHighlighter, type Highlighter } from "shiki";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

/** The old blog is dark, the new public site is light. */
export type CodeTheme = "github-dark" | "github-light-default";

const DEFAULT_THEME: CodeTheme = "github-dark";
const PLAIN_LANGUAGE = "text";
const PRE_CLASS = "overflow-x-auto font-mono text-xs p-4 bg-muted/40";
const PRE_OPENING = /<pre(\s|>)/;
// The theme's inline background would cover the card's own.
const PRE_BACKGROUND_STYLE =
  /(<pre[^>]*)(style="[^"]*background[^";]*;?[^"]*")([^>]*>)/g;

let highlighterPromise: Promise<Highlighter> | null = null;

const getHighlighter = (): Promise<Highlighter> => {
  highlighterPromise ??= createHighlighter({
    themes: [],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });

  return highlighterPromise;
};

/** The highlighted `<pre>` of a code block. Shiki escapes the code itself. */
export const highlightCode = async (
  code: string,
  language: string,
  theme: CodeTheme = DEFAULT_THEME
): Promise<string> => {
  const highlighter = await getHighlighter();
  const isSupported = Object.hasOwn(bundledLanguages, language);
  const lang = isSupported ? language : PLAIN_LANGUAGE;

  await highlighter.loadTheme(theme);

  if (isSupported) {
    await highlighter.loadLanguage(language as keyof typeof bundledLanguages);
  }

  return highlighter
    .codeToHtml(code, { lang, theme })
    .replace(PRE_OPENING, `<pre class="${PRE_CLASS}"$1`)
    .replace(PRE_BACKGROUND_STYLE, "$1$3");
};
