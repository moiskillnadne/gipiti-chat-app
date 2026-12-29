/**
 * Runs the double: `pnpm exec tsx tests/sign-in-double/start.ts`.
 * `SIGN_IN_DOUBLE_PORT` (4010) and `SIGN_IN_DOUBLE_SLOW_MS` (30000) change it.
 */
import { doublePort } from "./config";
import { createSignInDouble, DEFAULT_SLOW_MS } from "./server";

const start = async (): Promise<void> => {
  const double = createSignInDouble({
    slowMs: Number(process.env.SIGN_IN_DOUBLE_SLOW_MS) || DEFAULT_SLOW_MS,
  });
  const origin = await double.listen(doublePort(process.env));
  console.log(`[sign-in-double] listens on ${origin}`);
};

start().catch((error: unknown) => {
  console.error("[sign-in-double]", error);
  process.exitCode = 1;
});
