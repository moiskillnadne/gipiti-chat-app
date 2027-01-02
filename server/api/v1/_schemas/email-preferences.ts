import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

/** What the screens show about GIPITI's letters. */
export const emailPreferencesSchema = z.object({
  isAvailable: z.boolean().meta({
    description:
      "The letters may be offered to the account: the feature is on for it, its welcome bonus was not withheld and the letters are not stopped for good (a spam complaint, a dead address). An unconfirmed address is still available: the switch is then shown disabled.",
  }),
  isSubscribed: z.boolean(),
  isEmailVerified: z.boolean(),
  shouldOfferInChat: z.boolean().meta({
    description:
      "Ask in a new chat: available, the address was confirmed before the letters began, the user never answered and never closed the question.",
  }),
  email: z.string().nullable().meta({
    description: "Where the letters go; null while the feature is off.",
  }),
});

export const updateEmailPreferencesInputSchema = z.object({
  isSubscribed: z.boolean(),
  source: z.enum(["verify_page", "chat_banner", "account"]).meta({
    description: "The screen the user answered on.",
  }),
  textVersion: z.string().max(32).optional().meta({
    description:
      "The version of the consent wording the screen showed. Required to subscribe.",
  }),
});

export const emailPreferencesForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: z.object({
      reason: openEnum(["email_preferences_unavailable", "email_not_verified"]),
    }),
  },
} as const;

export const emailPreferencesBadRequestWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The consent wording is not one the server knows.",
    data: z.object({ reason: openEnum(["unknown_text_version"]) }),
  },
} as const;
