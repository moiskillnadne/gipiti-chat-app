import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

const isoDate = z.iso.datetime();

export const KNOWN_INTEGRATION_PROVIDERS = [
  "gmail",
  "google_calendar",
  "linear",
  "yougile",
  "kaiten",
  "planfix",
  "bitrix24",
  "mpstats",
  "yandex_disk",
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
  "app_return_unavailable",
  "cross_site_request",
] as const;

export const KNOWN_INTEGRATION_CONNECT_METHODS = ["consent", "token"] as const;

export const KNOWN_ACCESS_AFTER_DISCONNECT = [
  "ended",
  "kept",
  "kept_until_other_disconnected",
] as const;

/** `data.reason` of a 400 from `POST /me/integrations/{provider}/token`. */
export const KNOWN_INTEGRATION_TOKEN_REFUSALS = ["invalid_token"] as const;

export const integrationTokenRefusedDataSchema = z.object({
  reason: openEnum(KNOWN_INTEGRATION_TOKEN_REFUSALS),
});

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
  connectMethod: openEnum(KNOWN_INTEGRATION_CONNECT_METHODS).meta({
    description:
      "`consent`: `POST .../authorization`, then the service's own screen. `token`: the user pastes a token, `POST .../token`.",
  }),
  tokenPageUrl: z.url().nullable().meta({
    description: "With `token`: where the user takes the token.",
  }),
  accessAfterDisconnect: openEnum(KNOWN_ACCESS_AFTER_DISCONNECT).meta({
    description:
      "What disconnecting leaves at the service. `ended`: we revoke the access. `kept`: only our copy is deleted, the user revokes it at the service. `kept_until_other_disconnected`: it ends when the other service of the same vendor is disconnected too.",
  }),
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

export const integrationTokenInputSchema =
  integrationProviderInputSchema.extend({
    // The service trims and judges the token; this only bounds what it is given.
    token: z.string().max(10_000).meta({
      description:
        "A token made in the service, with or without the word `Bearer` or `OAuth`: up to 4096 visible ASCII characters.",
    }),
  });

export const integrationRequestInputSchema = z.object({
  // The service trims and measures the name; this only bounds what it is given.
  serviceName: z.string().max(1000).meta({
    description:
      "One line, up to 120 characters once spaces are collapsed, with at least one letter or digit.",
  }),
});

/** `data.reason` of a 400 from `POST .../authorization`. */
export const KNOWN_INTEGRATION_AUTHORIZATION_REFUSALS = [
  "invalid_app_redirect",
] as const;

export const integrationAuthorizationRefusedDataSchema = z.object({
  reason: openEnum(KNOWN_INTEGRATION_AUTHORIZATION_REFUSALS),
});

export const integrationAuthorizationInputSchema =
  integrationProviderInputSchema.extend({
    // Compared whole with the server's list; this only bounds it.
    appRedirect: z.string().max(200).optional().meta({
      description:
        "For the mobile app, with an access token: `gipiti://integration`. The consent screen then returns to the app, which finishes with `POST /me/integration-authorizations/completion`. Leave it out on the website.",
    }),
  });

/** `data.reason` of a 400 from the completion of an app's authorization. */
export const KNOWN_INTEGRATION_COMPLETION_REFUSALS = [
  "declined",
  "missing_permissions",
  "expired",
  "invalid_return",
] as const;

export const integrationCompletionRefusedDataSchema = z.object({
  reason: openEnum(KNOWN_INTEGRATION_COMPLETION_REFUSALS),
});

export const integrationCompletionInputSchema = z.object({
  // Ours is below this: the callback bounds what it seals.
  code: z.string().min(1).max(10_000).meta({
    description: "The `code` of the address the app was returned to.",
  }),
});

export const integrationAuthorizationSchema = z.object({
  authorizationUrl: z.url().meta({
    description:
      "The service's consent screen. Without `appRedirect`: open it in the browser that holds the session, the user comes back to `/account/integrations`. With it: open it in the system's sign-in browser window, the user comes back to that address.",
  }),
});

export const integrationActionInputSchema = z.object({
  actionId: z.string().min(1).max(64),
});

export const integrationDecisionInputSchema =
  integrationActionInputSchema.extend({
    decision: z.enum(["approve", "deny"]),
    choice: z.string().max(64).optional().meta({
      description:
        "With `approve`, while the action has a `servicePrompt`: the `value` of the picked choice.",
    }),
    promptId: z.string().max(64).optional().meta({
      description:
        "The `id` of the `servicePrompt` the choice was made for. When the question has changed since, nothing is sent.",
    }),
  });

export const KNOWN_INTEGRATION_FAILURE_REASONS = [
  "unsupported_prompt",
] as const;

export const integrationServicePromptSchema = z.object({
  id: z.string(),
  message: z.string().meta({
    description: "The service's own words. Show as plain text.",
  }),
  title: z.string().nullable(),
  description: z.string().nullable(),
  choices: z
    .array(
      z.object({
        value: z.string(),
        label: z.string(),
        isLasting: z.boolean().meta({
          description: "The service remembers it and will not ask again.",
        }),
      })
    )
    .meta({
      description: "Approvals only. Declining is the `deny` decision.",
    }),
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
  servicePrompt: integrationServicePromptSchema.optional().meta({
    description:
      "While `pending`: the service asked this before making the change, and waits for one of its choices.",
  }),
  failureReason: openEnum(KNOWN_INTEGRATION_FAILURE_REASONS).optional().meta({
    description:
      "`unsupported_prompt`: the service asked for something that cannot be shown.",
  }),
  state: openEnum(KNOWN_INTEGRATION_ACTION_STATES).meta({
    description:
      "`unknown`: it was sent, and the service did not say how it ended.",
  }),
  createdAt: isoDate,
  expiresAt: isoDate,
});

export type IntegrationActionDto = z.infer<typeof integrationActionSchema>;
