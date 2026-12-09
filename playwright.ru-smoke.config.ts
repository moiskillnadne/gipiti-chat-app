import { resolve } from "node:path";

import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

import { readRuSmokeEnv } from "./tests/ru-smoke/ru-smoke-env";

config({ path: ".env.local" });

const ruSmokeEnv = readRuSmokeEnv(process.env);

const FAKE_VOICE_WAV = resolve(
  __dirname,
  "tests/ru-smoke/fixtures/voice-ru.wav"
);

/** A fake microphone that plays the committed Russian phrase in a loop. */
const launchArgs = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  `--use-file-for-fake-audio-capture=${FAKE_VOICE_WAV}`,
];

/**
 * Smoke suite against the DEPLOYED site (production by default) through a
 * Russian mobile HTTP proxy. No web server, no global setup, no database.
 * See docs/ru-mobile-proxy-smoke.md.
 */
export default defineConfig({
  testDir: "./tests/ru-smoke",
  testIgnore: "**/__tests__/**",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report-ru-smoke", open: "never" }],
  ],
  outputDir: "test-results-ru-smoke",
  timeout: 5 * 60 * 1000,
  expect: { timeout: 60 * 1000 },
  use: {
    baseURL: ruSmokeEnv.baseUrl,
    ...(ruSmokeEnv.proxy ? { proxy: ruSmokeEnv.proxy } : {}),
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    navigationTimeout: 60_000,
    actionTimeout: 30_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      // Signs in once; its trace and screenshots are off so that the password
      // and the session cookie never land in an artifact.
      name: "setup",
      testMatch: /.*\.setup\.ts/,
      use: { ...devices["Desktop Chrome"], trace: "off", screenshot: "off" },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { args: launchArgs },
      },
      testMatch: /.*\.test\.ts/,
      dependencies: ["setup"],
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        launchOptions: { args: launchArgs },
      },
      testMatch: /.*\.test\.ts/,
      dependencies: ["setup"],
    },
  ],
});
