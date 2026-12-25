import type { Request } from "@playwright/test";

import { getIdleComposerButton } from "../helpers";
import { attachJson, expect, stripQuery, test } from "./host-log";
import { readRuSmokeEnv } from "./ru-smoke-env";
import {
  openNewChat,
  SMOKE_STORAGE_STATE_PATH,
  skipWithoutAccount,
} from "./smoke-account";

const env = readRuSmokeEnv(process.env);

const NON_BLANK_REGEX = /\S/;
const CHAT_PATH = "/api/chat";
const RESUME_PATH_REGEX = /^\/api\/chat\/[^/]+\/stream$/;
const NOTICE_FLAG = "ruSmokeReconnectNoticeSeen";
const STREAM_DEADLINE_MS = 4 * 60 * 1000;
const TEST_TIMEOUT_MS = STREAM_DEADLINE_MS + 2 * 60 * 1000;
const MIN_ANSWER_CHARS = 3000;
const PROMPT =
  "Это автоматический сетевой smoke-тест, отвечать подробно не нужно по смыслу, " +
  "важна длина. Напиши связный текст примерно на 1500 слов о истории " +
  "российских железных дорог.";

test.use({ storageState: SMOKE_STORAGE_STATE_PATH });

const isChatRequest = (request: Request): boolean => {
  const { pathname } = new URL(request.url());
  const isSend = request.method() === "POST" && pathname === CHAT_PATH;
  const isResume =
    request.method() === "GET" && RESUME_PATH_REGEX.test(pathname);
  return isSend || isResume;
};

/**
 * Remembers that the reconnect notice was ever in the DOM: a stream that
 * dropped and recovered ends with the notice gone, so the end state alone
 * cannot tell it from a clean one.
 */
const watchReconnectNotice = (flag: string): void => {
  const check = (): void => {
    if (document.querySelector('[data-testid="chat-reconnect-notice"]')) {
      sessionStorage.setItem(flag, "1");
    }
  };
  new MutationObserver(check).observe(document, {
    subtree: true,
    childList: true,
  });
};

test.describe("long chat stream", () => {
  test("a ~1500-word answer streams to the end", async ({ page }, testInfo) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    skipWithoutAccount(env);
    const deadline = Date.now() + STREAM_DEADLINE_MS;
    const remainingMs = (): number => Math.max(1000, deadline - Date.now());

    const failedRequests: string[] = [];
    let resumeRequests = 0;
    page.on("request", (request) => {
      if (isChatRequest(request) && request.method() === "GET") {
        resumeRequests += 1;
      }
    });
    page.on("requestfailed", (request) => {
      if (isChatRequest(request)) {
        failedRequests.push(
          `${request.method()} ${stripQuery(request.url())}: ${
            request.failure()?.errorText ?? "unknown"
          }`
        );
      }
    });
    await page.addInitScript(watchReconnectNotice, NOTICE_FLAG);

    const measurements: Record<string, unknown> = {};
    const assistantMessage = page.getByTestId("message-assistant");
    try {
      await openNewChat(page);
      await page.getByTestId("multimodal-input").fill(PROMPT);
      const startedAt = Date.now();
      await page.getByTestId("send-button").click();

      await expect(assistantMessage.first()).toContainText(NON_BLANK_REGEX, {
        timeout: remainingMs(),
      });
      measurements.firstTokenAfterMs = Date.now() - startedAt;

      await expect(page.getByTestId("stop-button")).toBeHidden({
        timeout: remainingMs(),
      });
      await expect(getIdleComposerButton(page)).toBeVisible({
        timeout: remainingMs(),
      });
      measurements.totalMs = Date.now() - startedAt;

      const answerText = await assistantMessage.first().innerText();
      measurements.answerChars = answerText.length;
      measurements.assistantMessages = await assistantMessage.count();
      measurements.interruptedMessages = await page
        .getByTestId("message-interrupted")
        .count();
      measurements.errorRows = await page.getByTestId("chat-error-row").count();
      measurements.isReconnectNoticeSeen = await page.evaluate(
        (flag) => sessionStorage.getItem(flag) === "1",
        NOTICE_FLAG
      );
    } finally {
      measurements.failedChatRequests = failedRequests;
      measurements.resumeRequests = resumeRequests;
      await attachJson(testInfo, "stream.json", measurements);
    }

    expect(failedRequests).toEqual([]);
    expect(measurements.isReconnectNoticeSeen).toBe(false);
    expect(measurements.interruptedMessages).toBe(0);
    expect(measurements.errorRows).toBe(0);
    expect(measurements.assistantMessages).toBe(1);
    expect(measurements.answerChars as number).toBeGreaterThan(
      MIN_ANSWER_CHARS
    );
  });
});
