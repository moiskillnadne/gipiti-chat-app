import { isAuthorizedCronRequest } from "@/server/cron/is-authorized-cron-request";
import { isMemoryEnabledForUser } from "@/server/http/is-memory-enabled";
import { checkMemoryPassRateLimit } from "@/server/http/rate-limit";
import { extractMemory } from "@/server/modules/memory/extract-memory";
import { describeError } from "@/server/modules/memory/log-pass";
import { runMemoryPasses } from "@/server/modules/memory/run-memory-passes";

export const maxDuration = 300;

/** Reads the chats that are due into memory, every 10 minutes. */
export async function GET(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const result = await runMemoryPasses({
      isEnabledForUser: isMemoryEnabledForUser,
      checkPassLimit: checkMemoryPassRateLimit,
      extract: extractMemory,
    });

    return Response.json(result);
  } catch (error) {
    console.error("[Cron:Memory] failed", describeError(error));

    return Response.json({ error: "Memory cron failed" }, { status: 500 });
  }
}
