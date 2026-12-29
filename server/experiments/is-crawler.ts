import { isBotUserAgent } from "@/server/modules/analytics/is-bot-user-agent";

// Robots the analytics check misses: most name their page in a `+http` URL
// ("compatible; YandexPagechecker/1.0; +http://yandex.com/bots"), the rest
// are listed.
const CRAWLER_PATTERN =
  /\+https?:\/\/|google-inspectiontool|googleother|google-read-aloud|vkshare|whatsapp|chatgpt-user|claude-user|perplexity-user/i;

/**
 * A search robot, link previewer or script. It always gets the old home page
 * while the test runs, so that search engines index one version of it.
 */
export const isCrawler = (userAgent: string | null): boolean =>
  isBotUserAgent(userAgent) || CRAWLER_PATTERN.test(userAgent ?? "");
