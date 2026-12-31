/** CloudPayments and the mail service over `fetch`. */
import { randomUUID } from "node:crypto";

import { vi } from "vitest";

export type SentLetter = { to: string; subject: string; text: string };

/**
 * CloudPayments and the mail service over `fetch`. A refusing provider fails
 * every call about a recurrent.
 */
export const stubServices = ({
  isProviderRefusing = false,
}: {
  isProviderRefusing?: boolean;
} = {}): { letters: SentLetter[]; cancelled: string[] } => {
  const letters: SentLetter[] = [];
  const cancelled: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const answer = (payload: unknown): Promise<Response> =>
      Promise.resolve(Response.json(payload));
    const url = String(input instanceof Request ? input.url : input);
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (url.includes("resend")) {
      letters.push({ ...body, to: String(body.to) });
      return answer({ id: randomUUID() });
    }
    if (isProviderRefusing) {
      return Promise.reject(new Error("provider timeout"));
    }
    if (url.endsWith("/subscriptions/cancel")) {
      cancelled.push(body.Id);
    }

    return answer({
      Success: true,
      Model: { Status: "Cancelled" },
      Message: null,
    });
  });

  return { letters, cancelled };
};
