import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { moneySchema } from "@/server/api/v1/_schemas/money";

/** Sign-in services known when this version of the API was written. */
export const KNOWN_SIGN_IN_SERVICES = ["yandex", "vk"] as const;

/**
 * Version gates for one native platform. All null until the app ships and the
 * values are configured; a client treats null as "no requirement".
 */
const clientVersionsSchema = z.object({
  minSupportedVersion: z.string().nullable(),
  latestVersion: z.string().nullable(),
  updateUrl: z.string().nullable(),
});

const readFrontSchema = z
  .object({ storeBaseUrl: z.string(), frontBaseUrl: z.string() })
  .nullable()
  .meta({
    description:
      "Set only for a request that came through the proxy in Russia; null means read files from their own addresses. When set, an https URL whose host is the host of `storeBaseUrl` is read as `frontBaseUrl` followed by the URL's path, query and fragment. Every other URL (another host, `data:`, a relative path) stays as it is. Rewrite only what is displayed or downloaded: what is stored or sent back to the API keeps the original URL.",
  });

const attachmentLimitsSchema = z.object({
  maxSizeBytes: z.number().int().positive(),
  maxFilesPerMessage: z.number().int().positive().nullable().meta({
    description:
      "Null: no fixed number. What one model takes is in `GET /models`.",
  }),
  maxNameLength: z.number().int().positive(),
  mediaTypes: z.array(z.string()).meta({
    description:
      "The media types a file part of a chat message may have: the type after the upload, as `POST /uploads/{uploadId}/complete` answers it.",
  }),
  textExtensions: z.array(z.string()).meta({
    description:
      "Lower-case extensions, with the dot, of text and code files. Such a file is accepted as text whatever media type the device reports for it, unless that is one of the other types of `mediaTypes`.",
  }),
});

/** Settings a client reads before signing in. */
export const configSchema = z.object({
  clients: z.object({
    ios: clientVersionsSchema,
    android: clientVersionsSchema,
  }),
  features: z.object({
    signup: z.boolean().meta({ description: "New accounts can be created." }),
    referralCodes: z.boolean().meta({
      description: "An invitation code can be given at sign-up.",
    }),
    signInServices: z.array(openEnum(KNOWN_SIGN_IN_SERVICES)).meta({
      description:
        "Services a mobile app can sign in with now: each is switched on, and so is signing in from the app of the platform named by the `X-Client-Platform` request header. Empty without that header or with an unknown value.",
    }),
  }),
  media: z.object({ readFront: readFrontSchema }),
  attachments: attachmentLimitsSchema,
  legal: z.object({ offerUrl: z.string(), privacyUrl: z.string() }),
  bonuses: z.object({
    welcome: moneySchema,
    emailConfirm: moneySchema,
    onboardingQuiz: moneySchema,
  }),
  topup: z.object({
    minimum: moneySchema,
    maximum: moneySchema,
    presets: z.array(moneySchema),
  }),
});

export type Config = z.infer<typeof configSchema>;
