/**
 * Integration tests: real Postgres, no module-path mocks.
 *
 *   pnpm test:integration
 *
 * Kept apart from `vitest.config.ts` on purpose, so `vitest run` and
 * `pnpm check` can never start a test that touches a database.
 */
import { resolve } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

import { resolveTestDatabase } from "./tests/integration/test-database-url";

const testDatabase = resolveTestDatabase();

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["**/__integration__/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ".claude/**", "**/.next/**"],
    globalSetup: ["tests/integration/global-setup.ts"],
    // One database is shared by every file, and each file resets its tables.
    fileParallelism: false,
    // next-auth imports `next/server` without the extension, which Node ESM
    // refuses; Vite resolves it. Needed by tests that load the v1 router.
    // `flags` does the same, and sign-up reads the `isSignupEnabled` flag.
    server: { deps: { inline: ["next-auth", "flags"] } },
    env: {
      // `server/db/connection.ts` reads POSTGRES_URL once, at import.
      POSTGRES_URL: testDatabase.connectionString,
      CLOUDPAYMENTS_PUBLIC_ID: "pk_integration_test",
      CLOUDPAYMENTS_API_SECRET: "integration-test-api-secret",
      // The email client refuses to load without them; no request leaves the
      // process, tests that send mail stub `fetch`.
      RESEND_API_KEY: "re_integration_test",
      // Loading the v1 router builds the NextAuth config, which needs a secret.
      AUTH_SECRET: "integration-test-auth-secret-0123456789abcdef",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    },
  },
  resolve: {
    alias: {
      "server-only": resolve(
        __dirname,
        "tests/integration/server-only-stub.ts"
      ),
      "@": resolve(__dirname, "."),
    },
  },
});
