import { ORPCError } from "@orpc/client";

import { V1_PREFIX } from "@/client/shared/api/contract";

const NOT_FOUND = 404;

type ErrorBody = { code?: string; message?: string; data?: unknown };

/**
 * `DELETE /memory/facts/{factId}`; resolves once the fact is gone (404 counts)
 * and rejects as the API client would. A plain `fetch` with `keepalive`, which
 * the oRPC client cannot set: the request is often made as the page is left,
 * and must outlive it.
 */
export const forgetMemoryFact = async (factId: string): Promise<void> => {
  const response = await fetch(
    `${V1_PREFIX}/memory/facts/${encodeURIComponent(factId)}`,
    { method: "DELETE", keepalive: true }
  );
  if (response.ok || response.status === NOT_FOUND) {
    return;
  }
  const body: ErrorBody = await response.json().catch(() => ({}));

  throw new ORPCError(body.code ?? "INTERNAL_SERVER_ERROR", {
    status: response.status,
    message: body.message,
    data: body.data,
  });
};
