import { oc } from "@orpc/contract";
import { z } from "zod/v4";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  forbiddenError,
  notFoundError,
  serviceUnavailableError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import { openEnum } from "@/server/api/_kit/open-enum";
import {
  changePasswordOutputSchema,
  passwordInputSchema,
} from "@/server/api/v1/_schemas/auth";
import {
  badRequestWithReason,
  tooManyRequestsWithRetry,
} from "@/server/api/v1/_schemas/auth-errors";

const TAGS = ["me"];

const providerField = openEnum(["yandex", "vk"] as const);

const signInMethodsSchema = z.object({
  hasPassword: z.boolean(),
  email: z.string(),
  isEmailVerified: z.boolean(),
  services: z.array(
    z.object({
      provider: providerField,
      email: z.string().nullable().meta({
        description: "As the service reported it when it was connected.",
      }),
      connectedAt: z.iso.datetime(),
    })
  ),
  availableProviders: z.array(providerField).meta({
    description: "The services that can be connected now.",
  }),
});

const conflictError = {
  CONFLICT: {
    status: 409,
    message: "The request conflicts with the state of the account.",
    data: z.object({
      reason: openEnum(["last_method", "password_already_set"] as const),
    }),
  },
} as const;

export const meSignInMethodsContract = {
  list: oc
    .errors({ ...unauthorizedError })
    .route({
      method: "GET",
      path: "/me/sign-in-methods",
      spec: callerAccess("required"),
      summary: "The ways to sign in to the caller's account",
      tags: TAGS,
    })
    .output(signInMethodsSchema),

  disconnect: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...notFoundError,
      ...conflictError,
    })
    .route({
      method: "DELETE",
      path: "/me/sign-in-methods/{provider}",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Disconnect a sign-in service",
      description:
        "A 204 also when it was not connected. 409 `last_method` when the account would be left with no way to sign in. Works while the service is switched off. Connecting is done by the website: `/api/sign-in/{provider}/start?purpose=link`.",
      tags: TAGS,
    })
    .input(z.object({ provider: z.string() })),

  requestPasswordCode: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...conflictError,
      ...tooManyRequestsWithRetry,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/me/sign-in-methods/password-code",
      spec: callerAccess("required"),
      summary: "Email a code for setting the first password",
      description:
        "Only for an account without a password (409 `password_already_set`). The code is good for 30 minutes. 429 with `retryAfterSeconds` within a minute of the last code, and with `reason: too_many_attempts` when no more letters may be sent for now; 503 when the letter could not be sent.",
      tags: TAGS,
    })
    .output(z.object({ resendInSeconds: z.number().int() })),

  setPassword: oc
    .errors({
      ...unauthorizedError,
      ...forbiddenError,
      ...badRequestWithReason,
      ...conflictError,
      ...tooManyRequestsWithRetry,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/me/sign-in-methods/password",
      spec: callerAccess("required"),
      summary: "Set the first password with the emailed code",
      description:
        "400 `weak_password`, `invalid_code` (with `attemptsLeft`) or `expired_code`; 409 `password_already_set`; 429 after too many wrong codes. On success the email counts as confirmed and every other session ends; the caller stays signed in as after `POST /auth/password/change`.",
      tags: TAGS,
    })
    .input(
      z.object({
        code: z.string().regex(/^\d{6}$/),
        newPassword: passwordInputSchema,
      })
    )
    .output(changePasswordOutputSchema),
};
