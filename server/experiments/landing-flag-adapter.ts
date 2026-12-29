import { createVercelAdapter } from "@flags-sdk/vercel";
import { createClient } from "@vercel/flags-core";

/**
 * How long a cold instance waits for the flags stream before it answers from
 * the definitions bundled into the deployment. The library's default, 3000 ms,
 * is longer than `LANDING_FLAG_TIMEOUT_MS`, so the proxy's cap would always
 * fire first and every slow cold start would be a failed read.
 */
export const FLAG_STREAM_INIT_TIMEOUT_MS = 600;

/**
 * The experiment's flag has a client of its own, so that the other flags keep
 * the library's timing.
 */
export const landingFlagAdapter = createVercelAdapter(
  // Unset (local runs, the build): the library falls back to OIDC.
  createClient(process.env.FLAGS || undefined, {
    stream: { initTimeoutMs: FLAG_STREAM_INIT_TIMEOUT_MS },
  })
);
