import { oc } from "@orpc/contract";
import { z } from "zod/v4";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { forbiddenError } from "@/server/api/_kit/common-errors";

const MAX_EVENTS = 20;

// A longer list is refused without its elements being read.
const eventListSchema = z.preprocess(
  (events) =>
    Array.isArray(events) && events.length > MAX_EVENTS ? null : events,
  z.array(z.record(z.string(), z.unknown())).max(MAX_EVENTS)
);

// The events are checked one by one against the catalogue by the module, so
// that one bad event (an old tab, a newer client) never refuses the batch.
const journalInputSchema = z.object({
  sentAt: z.number().describe("The client's clock, in epoch milliseconds."),
  events: eventListSchema,
});

export const journalContract = {
  write: oc
    .errors({
      ...forbiddenError,
      PAYLOAD_TOO_LARGE: {
        status: 413,
        message: "The batch is too large.",
      },
    })
    .route({
      method: "POST",
      path: "/journal",
      spec: callerAccess("optional"),
      successStatus: 204,
      summary: "Record page views and product events",
      description:
        "The website's own analytics: at most 20 events and 16 KB per request. Events the server does not know are dropped without an error, as is a batch from a bot or past the rate limit. The account comes from the session, the anonymous browser id from the `gipiti_aid` cookie; a batch with neither is dropped. No IP address and no query string is stored, except the three UTM values in the context. 413 for a larger body.",
      tags: ["journal"],
    })
    .input(journalInputSchema),
};
