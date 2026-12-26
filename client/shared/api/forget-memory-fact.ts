import { V1_PREFIX } from "@/client/shared/api/contract";

const NOT_FOUND = 404;

/**
 * `DELETE /memory/facts/{factId}`, true when the fact is gone (404 counts). A
 * plain `fetch` with `keepalive`, which the oRPC client cannot set: the request
 * is often made as the page is left, and must outlive it.
 */
export const forgetMemoryFact = async (factId: string): Promise<boolean> => {
  const response = await fetch(
    `${V1_PREFIX}/memory/facts/${encodeURIComponent(factId)}`,
    { method: "DELETE", keepalive: true }
  );

  return response.ok || response.status === NOT_FOUND;
};
