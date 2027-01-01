import { defineConfig, devices } from "@playwright/test";

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import { config } from "dotenv";

import {
  EDITION_NOTICE,
  EDITION_NOTICE_COOKIE,
} from "./lib/legal/edition-notice";

import {
  DOUBLE_CREDENTIALS,
  DOUBLE_ENCRYPTION_KEY,
  DOUBLE_HEALTH_PATH,
  doubleOrigin,
  doublePort,
} from "./tests/sign-in-double/config";

config({
  path: ".env.local",
});

/* Use process.env.PORT by default and fallback to port 3000 */
const PORT = process.env.PORT || 3000;

/**
 * Set webServer.url and use.baseURL with the location
 * of the WebServer respecting the correct set port
 */
const baseURL = `http://localhost:${PORT}`;

/** The local stand-in for Yandex ID and VK ID (tests/sign-in-double/). */
const signInDoublePort = doublePort(process.env);
const signInDoubleOrigin = doubleOrigin(signInDoublePort);

/**
 * A `.env.local` pulled from Vercel names these, and the double does not run
 * with `VERCEL` set. They are emptied, not removed, because Next would load them
 * from the file again; the app takes an empty value as unset. A machine that
 * does not have them gets nothing added.
 */
const withoutVercel = Object.fromEntries(
  ["VERCEL", "VERCEL_ENV"]
    .filter((name) => process.env[name] !== undefined)
    .map((name) => [name, ""])
);

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: "./tests",
  globalSetup: "./tests/global-setup.ts",
  globalTeardown: "./tests/global-teardown.ts",
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 2 : 8,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: "html",
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL,

    /*
     * The notice about a new edition of the legal texts starts closed, so that
     * it takes no room in the specs; `edition-notice.test.ts` opens it.
     */
    storageState: {
      cookies: [
        {
          name: EDITION_NOTICE_COOKIE,
          value: EDITION_NOTICE.id,
          domain: "localhost",
          path: "/",
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    },

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "retain-on-failure",
  },

  /* Configure global timeout for each test */
  timeout: 120 * 1000, // 120 seconds
  expect: {
    timeout: 120 * 1000,
  },

  /* Configure projects */
  projects: [
    {
      name: "e2e",
      testMatch: /e2e\/.*.test.ts/,
      use: {
        ...devices["Desktop Chrome"],
      },
    },
    {
      name: "routes",
      testMatch: /routes\/.*.test.ts/,
      use: {
        ...devices["Desktop Chrome"],
      },
    },

    // {
    //   name: 'firefox',
    //   use: { ...devices['Desktop Firefox'] },
    // },

    // {
    //   name: 'webkit',
    //   use: { ...devices['Desktop Safari'] },
    // },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: "pnpm exec tsx tests/sign-in-double/start.ts",
      url: `${signInDoubleOrigin}${DOUBLE_HEALTH_PATH}`,
      reuseExistingServer: !process.env.CI,
      env: {
        ...withoutVercel,
        SIGN_IN_DOUBLE_PORT: String(signInDoublePort),
      },
    },
    {
      command: "pnpm dev",
      url: `${baseURL}/ping`,
      timeout: 120 * 1000,
      reuseExistingServer: !process.env.CI,
      /* Added to the environment, and over what `.env.local` says. */
      env: {
        ...withoutVercel,
        /* Auth.js reads an empty `VERCEL` as "do not trust the host". */
        ...("VERCEL" in withoutVercel && { AUTH_TRUST_HOST: "true" }),
        NEXT_PUBLIC_APP_URL: baseURL,
        /* A release that does not exist, for `tests/e2e/app-page.test.ts`. */
        APP_RELEASE_SAMPLE: "1",
        SIGN_IN_SERVICE_DOUBLE_ORIGIN: signInDoubleOrigin,
        YANDEX_ID_CLIENT_ID: DOUBLE_CREDENTIALS.yandexClientId,
        YANDEX_ID_CLIENT_SECRET: DOUBLE_CREDENTIALS.yandexClientSecret,
        VK_ID_CLIENT_ID: DOUBLE_CREDENTIALS.vkClientId,
        INTEGRATIONS_ENCRYPTION_KEY:
          process.env.INTEGRATIONS_ENCRYPTION_KEY || DOUBLE_ENCRYPTION_KEY,
      },
    },
  ],
});
