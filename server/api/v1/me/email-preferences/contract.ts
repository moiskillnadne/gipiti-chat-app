import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { unauthorizedError } from "@/server/api/_kit/common-errors";
import {
  emailPreferencesBadRequestWithReason,
  emailPreferencesForbiddenWithReason,
  emailPreferencesSchema,
  updateEmailPreferencesInputSchema,
} from "@/server/api/v1/_schemas/email-preferences";

export const meEmailPreferencesContract = {
  get: oc
    .errors(unauthorizedError)
    .route({
      method: "GET",
      path: "/me/email-preferences",
      spec: callerAccess("required"),
      summary: "The caller's consent to GIPITI's letters",
      description:
        "Read from the database on every call. With the feature off for the account every flag is false and `email` is null.",
      tags: ["me"],
    })
    .output(emailPreferencesSchema),

  update: oc
    .errors({
      ...unauthorizedError,
      ...emailPreferencesForbiddenWithReason,
      ...emailPreferencesBadRequestWithReason,
    })
    .route({
      method: "PUT",
      path: "/me/email-preferences",
      spec: callerAccess("required"),
      summary: "Subscribe to GIPITI's letters or unsubscribe",
      description:
        "Repeating a call changes nothing. Subscribing: 403 `email_preferences_unavailable` (see `isAvailable`) or `email_not_verified`, 400 `unknown_text_version` for a missing or unknown `textVersion`. Unsubscribing always works. Answers with the state after the change.",
      tags: ["me"],
    })
    .input(updateEmailPreferencesInputSchema)
    .output(emailPreferencesSchema),

  dismissBanner: oc.errors(unauthorizedError).route({
    method: "POST",
    path: "/me/email-preferences/banner-dismissal",
    spec: callerAccess("required"),
    successStatus: 204,
    summary: "Close the question about the letters for good",
    description: "Repeating the call is a 204.",
    tags: ["me"],
  }),
};
