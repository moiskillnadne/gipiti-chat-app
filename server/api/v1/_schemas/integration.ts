import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

const isoDate = z.iso.datetime();

export const KNOWN_INTEGRATION_PROVIDERS = [
  "gmail",
  "google_calendar",
  "linear",
] as const;

export const KNOWN_INTEGRATION_ACCESS_STATES = [
  "available",
  "purchase_required",
  "disabled",
] as const;

export const KNOWN_INTEGRATION_STATUSES = [
  "not_connected",
  "active",
  "needs_reauth",
] as const;

export const KNOWN_INTEGRATION_ACTION_STATES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "denied",
  "expired",
  "unknown",
] as const;

/** `data.reason` of a 403 from the integration endpoints. */
export const KNOWN_INTEGRATION_FORBIDDEN_REASONS = [
  "integrations_unavailable",
  "purchase_required",
  "cross_site_request",
] as const;

export const integrationForbiddenDataSchema = z.object({
  reason: openEnum(KNOWN_INTEGRATION_FORBIDDEN_REASONS),
});

export const integrationSchema = z.object({
  provider: openEnum(KNOWN_INTEGRATION_PROVIDERS),
  name: z.string().meta({ description: "The product's name." }),
  status: openEnum(KNOWN_INTEGRATION_STATUSES).meta({
    description:
      "`needs_reauth`: the access has ended, the user has to connect the service again.",
  }),
  accountLabel: z.string().nullable().meta({
    description: "The connected account (an email), when the service tells it.",
  }),
  connectedAt: isoDate.nullable(),
});

export type IntegrationDto = z.infer<typeof integrationSchema>;

export const integrationListSchema = z.object({
  items: z.array(integrationSchema),
  access: z.object({
    state: openEnum(KNOWN_INTEGRATION_ACCESS_STATES).meta({
      description:
        "`purchase_required`: for accounts that have paid at least once. While `disabled`, `items` is empty.",
    }),
  }),
});

export const integrationProviderInputSchema = z.object({
  provider: z.string().min(1).max(64),
});

export const integrationAuthorizationSchema = z.object({
  authorizationUrl: z.url().meta({
    description:
      "The service's consent screen. Open it in the browser that holds the session: the user comes back to `/account/integrations`.",
  }),
});

export const integrationActionInputSchema = z.object({
  actionId: z.string().min(1).max(64),
});

export const integrationDecisionInputSchema =
  integrationActionInputSchema.extend({
    decision: z.enum(["approve", "deny"]),
  });

export const integrationActionSchema = z.object({
  id: z.uuid(),
  provider: openEnum(KNOWN_INTEGRATION_PROVIDERS),
  serviceName: z.string(),
  toolName: z.string(),
  arguments: z.record(z.string(), z.unknown()).meta({
    description: "Exactly what is sent to the service on approval.",
  }),
  targetLabels: z.record(z.string(), z.string()).optional().meta({
    description:
      "Names of what ids in `arguments` point at, by id, as the service answered. For display only; absent when unknown.",
  }),
  state: openEnum(KNOWN_INTEGRATION_ACTION_STATES).meta({
    description:
      "`unknown`: it was sent, and the service did not say how it ended.",
  }),
  createdAt: isoDate,
  expiresAt: isoDate,
});

export type IntegrationActionDto = z.infer<typeof integrationActionSchema>;
