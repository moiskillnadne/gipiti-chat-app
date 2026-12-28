import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  badRequestError,
  forbiddenError,
  notFoundError,
  tooManyRequestsError,
  unauthorizedError,
  upstreamError,
} from "@/server/api/_kit/common-errors";
import {
  integrationActionInputSchema,
  integrationActionSchema,
  integrationAuthorizationSchema,
  integrationDecisionInputSchema,
  integrationListSchema,
  integrationProviderInputSchema,
  integrationRequestInputSchema,
  integrationSchema,
  integrationTokenInputSchema,
} from "@/server/api/v1/_schemas/integration";
import {
  integrationForbiddenWithReason,
  integrationTokenRefused,
} from "@/server/api/v1/_schemas/integration-errors";

const TAGS = ["me", "integrations"];

export const meIntegrationsContract = {
  list: oc
    .errors({ ...unauthorizedError })
    .route({
      method: "GET",
      path: "/me/integrations",
      spec: callerAccess("required"),
      summary: "The services the caller can connect",
      description:
        "The services switched on for the caller, each with the caller's connection. In a chat the model uses the connected ones on its own.",
      tags: TAGS,
    })
    .output(integrationListSchema),

  authorize: oc
    .errors({
      ...unauthorizedError,
      ...integrationForbiddenWithReason,
      ...notFoundError,
      ...tooManyRequestsError,
      ...upstreamError,
    })
    .route({
      method: "POST",
      path: "/me/integrations/{provider}/authorization",
      spec: callerAccess("required"),
      summary: "Start connecting a service",
      description:
        "Answers with the address of the service's consent screen, valid for 10 minutes and once. 404 for a service that is not offered here. A service that is already connected is connected anew.",
      tags: TAGS,
    })
    .input(integrationProviderInputSchema)
    .output(integrationAuthorizationSchema),

  connectWithToken: oc
    .errors({
      ...unauthorizedError,
      ...integrationTokenRefused,
      ...integrationForbiddenWithReason,
      ...notFoundError,
      ...tooManyRequestsError,
      ...upstreamError,
    })
    .route({
      method: "POST",
      path: "/me/integrations/{provider}/token",
      spec: callerAccess("required"),
      summary: "Connect a service with a token",
      description:
        "For a service whose `connectMethod` is `token`. The token is tried at the service and stored only if it is taken; a service that is already connected is connected anew, and keeps the old connection when the new token is refused. 400 `invalid_token` for a token that is malformed or refused, 404 for a service that is not offered here or is not connected by a token, 502 when the service does not answer.",
      tags: TAGS,
    })
    .input(integrationTokenInputSchema)
    .output(integrationSchema),

  disconnect: oc
    .errors({ ...unauthorizedError, ...forbiddenError, ...notFoundError })
    .route({
      method: "DELETE",
      path: "/me/integrations/{provider}",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Disconnect a service",
      description:
        "Ends the access at the service where possible and deletes the tokens. A 204 also when nothing was connected. Works while the feature is off.",
      tags: TAGS,
    })
    .input(integrationProviderInputSchema),

  request: oc
    .errors({
      ...unauthorizedError,
      ...badRequestError,
      ...integrationForbiddenWithReason,
      ...tooManyRequestsError,
    })
    .route({
      method: "POST",
      path: "/me/integration-requests",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Ask for a service that is missing",
      description:
        "Records which service the caller misses. Needs no payment. The same name again, in any letter case, is a 204 and adds nothing. 400 for a name with no letter or digit or a too long one, 429 after 10 requests in a day.",
      tags: TAGS,
    })
    .input(integrationRequestInputSchema),

  actions: {
    get: oc
      .errors({ ...unauthorizedError, ...notFoundError })
      .route({
        method: "GET",
        path: "/me/integration-actions/{actionId}",
        spec: callerAccess("required"),
        summary: "A change the model proposed in a connected service",
        tags: TAGS,
      })
      .input(integrationActionInputSchema)
      .output(integrationActionSchema),

    decide: oc
      .errors({
        ...unauthorizedError,
        ...badRequestError,
        ...integrationForbiddenWithReason,
        ...notFoundError,
      })
      .route({
        method: "POST",
        path: "/me/integration-actions/{actionId}/decision",
        spec: callerAccess("required"),
        summary: "Approve or decline a proposed change",
        description:
          "`approve` makes the change now, once, with exactly the arguments shown. Repeating a decision, or deciding an expired action, changes nothing and answers with the action as it is. A service may ask its own question instead of making the change: the action stays `pending` with a `servicePrompt`, and is approved with `choice` and `promptId`. A `choice` that is not one of them is a 400.",
        tags: TAGS,
      })
      .input(integrationDecisionInputSchema)
      .output(integrationActionSchema),
  },
};
