import { withCron } from "@/server/cron/with-cron";
import { isMemoryEnabledForUser } from "@/server/http/is-memory-enabled";
import { checkMemoryPassRateLimit } from "@/server/http/rate-limit";
import { extractMemory } from "@/server/modules/memory/extract-memory";
import { describeError } from "@/server/modules/memory/log-pass";
import { runMemoryPasses } from "@/server/modules/memory/run-memory-passes";

export const maxDuration = 300;

/** Reads the chats that are due into memory, every 10 minutes. */
export const GET = withCron({
  name: "memory",
  failureMessage: "Memory cron failed",
  // A failed query's values may hold memory text: only the name and code.
  describeFailure: describeError,
  run: () =>
    runMemoryPasses({
      isEnabledForUser: isMemoryEnabledForUser,
      checkPassLimit: checkMemoryPassRateLimit,
      extract: extractMemory,
    }),
});
