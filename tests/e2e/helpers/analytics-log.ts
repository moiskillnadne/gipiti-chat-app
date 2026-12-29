import type { Page } from "@playwright/test";

const ANALYTICS_STORAGE_KEY = "__gipitiAnalyticsE2e";

export type LoggedEntry = {
  type: "track" | "page" | "identify" | "experiment";
  name?: string;
  props?: unknown;
  path?: string;
  context?: { experiments?: Record<string, string> };
};

/**
 * The debug sink pushes into `window.__gipitiAnalytics`, which a full page
 * load empties. The array is rebuilt from `sessionStorage` on every load and
 * written back on each push, so the log of the whole scenario survives.
 */
export const installAnalyticsLog = async (page: Page): Promise<void> => {
  await page.addInitScript((storageKey: string) => {
    const log: unknown[] = JSON.parse(
      window.sessionStorage.getItem(storageKey) ?? "[]"
    );
    const push = log.push.bind(log);
    log.push = (...entries: unknown[]): number => {
      const length = push(...entries);
      window.sessionStorage.setItem(storageKey, JSON.stringify(log));
      return length;
    };
    (window as unknown as { __gipitiAnalytics: unknown[] }).__gipitiAnalytics =
      log;
  }, ANALYTICS_STORAGE_KEY);
};

export const readAnalyticsLog = (page: Page): Promise<LoggedEntry[]> =>
  page.evaluate(
    (storageKey: string) =>
      JSON.parse(window.sessionStorage.getItem(storageKey) ?? "[]"),
    ANALYTICS_STORAGE_KEY
  );
