import type { Request } from "@playwright/test";

import { attachJson, expect, test, watchSockets } from "./host-log";
import { readRuSmokeEnv } from "./ru-smoke-env";
import {
  openNewChat,
  SMOKE_STORAGE_STATE_PATH,
  skipWithoutAccount,
} from "./smoke-account";

const env = readRuSmokeEnv(process.env);

const VOICE_BUTTON_WAIT_MS = 10_000;
const FIRST_TEXT_WAIT_MS = 30_000;
const FINAL_TEXT_WAIT_MS = 30_000;
const TEST_TIMEOUT_MS = 3 * 60 * 1000;
const VOICE_SESSIONS_PATH = "/api/v1/voice-sessions";
const READ_TIMEOUT_MS = 1000;

test.use({ storageState: SMOKE_STORAGE_STATE_PATH });

const isStartRequest = (request: Request): boolean =>
  request.method() === "POST" &&
  new URL(request.url()).pathname === VOICE_SESSIONS_PATH;

test.describe("voice dictation (browser -> AI Gateway WebSocket, bypasses nginx)", () => {
  test("dictates a Russian phrase into the composer", async ({
    page,
  }, testInfo) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    skipWithoutAccount(env);
    // The gateway socket is the only one that is not on our own host.
    const siteHost = new URL(env.baseUrl).host;
    const sockets = watchSockets(page, (host) => host !== siteHost);
    const measurements: Record<string, unknown> = {};
    page.on("response", (response) => {
      if (isStartRequest(response.request())) {
        measurements.voiceSessionStartStatus = response.status();
      }
    });

    await openNewChat(page);
    const voiceButton = page.getByTestId("voice-button");
    const isVoiceAvailable = await voiceButton
      .waitFor({ state: "visible", timeout: VOICE_BUTTON_WAIT_MS })
      .then(() => true)
      .catch(() => false);
    if (!isVoiceAvailable) {
      testInfo.annotations.push({
        type: "voice-disabled",
        description: "isVoiceInputEnabled is off for this account",
      });
    }
    test.skip(!isVoiceAvailable, "isVoiceInputEnabled is off for this account");

    const recordingBar = page.getByTestId("voice-recording-bar");
    const liveText = page.getByTestId("voice-live-text");
    const errorToast = page.locator('[data-sonner-toast][data-type="error"]');
    const composerInput = page.getByTestId("multimodal-input");
    const readText = async (locator: typeof liveText): Promise<string> =>
      (
        (await locator
          .textContent({ timeout: READ_TIMEOUT_MS })
          .catch(() => "")) ?? ""
      ).trim();

    try {
      const startedAt = Date.now();
      await voiceButton.click();
      await expect(recordingBar).toBeVisible();

      await expect
        .poll(
          async () => {
            const toastText = await readText(errorToast.first());
            if (toastText) {
              throw new Error(`Voice dictation failed, toast: ${toastText}`);
            }
            return (await readText(liveText)).length;
          },
          { timeout: FIRST_TEXT_WAIT_MS }
        )
        .toBeGreaterThan(0);
      measurements.firstTextAfterMs = Date.now() - startedAt;

      await page.getByTestId("voice-done-button").click();
      await expect
        .poll(async () => (await composerInput.inputValue()).trim(), {
          timeout: FINAL_TEXT_WAIT_MS,
        })
        .not.toBe("");
    } finally {
      measurements.finalTextLength = (
        await composerInput.inputValue().catch(() => "")
      ).length;
      measurements.sockets = sockets;
      // A recording left open keeps its whole reservation of the day's budget;
      // cancel makes the client send `finish`, which lowers it.
      const isStillRecording = await recordingBar
        .isVisible()
        .catch(() => false);
      if (isStillRecording) {
        await page
          .getByTestId("voice-cancel-button")
          .click({ timeout: 5000 })
          .catch(() => null);
        measurements.didCancelOpenRecording = true;
      }
      await attachJson(testInfo, "voice.json", measurements);
    }
  });
});
