import { TEXT_ATTACHMENT_EXTENSIONS } from "@/lib/ai/text-attachments";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_NAME_LENGTH,
} from "@/lib/attachments/attachment-limits";
import {
  POTX_MIME_TYPE,
  PPTX_MIME_TYPE,
} from "@/lib/attachments/presentation-types";
import {
  DEFAULT_CURRENCY_CODE,
  EMAIL_CONFIRM_BONUS_MAJOR_UNITS,
  ONBOARDING_QUIZ_BONUS_MAJOR_UNITS,
  TOPUP_MAX_MAJOR_UNITS,
  TOPUP_MIN_MAJOR_UNITS,
  TOPUP_PRESETS_MAJOR_UNITS,
  WELCOME_GRANT_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import type { BlobReadFront } from "@/lib/blob/blob-read-url";
import type { Config } from "@/server/api/v1/_schemas/config";
import type { Money } from "@/server/api/v1/_schemas/money";

type ConfigInput = {
  isSignupEnabled: boolean;
  /** The invite program for a visitor nobody knows yet. */
  isReferralProgramOn: boolean;
  /** Minor-unit exponent of the default currency (2 for RUB). */
  minorUnits: number;
  clients: Config["clients"];
  signInServices: Config["features"]["signInServices"];
  /** Null unless the request came through the proxy. */
  readFront: BlobReadFront | null;
  appOrigin: string;
};

/**
 * What a file part of the chat turn may be. A unit test checks the list
 * against the turn's own schema and the upload policy.
 */
export const CHAT_ATTACHMENT_MEDIA_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  PPTX_MIME_TYPE,
  POTX_MIME_TYPE,
  "text/markdown",
  "text/plain",
  "text/csv",
  "text/tab-separated-values",
];

const toReadFront = (
  front: BlobReadFront | null
): Config["media"]["readFront"] =>
  front && {
    storeBaseUrl: `https://${front.storeHost}`,
    frontBaseUrl: front.frontUrl,
  };

/** The public config: the billing constants as money, plus what is set. */
export const toConfigDto = ({
  isSignupEnabled,
  isReferralProgramOn,
  minorUnits,
  clients,
  signInServices,
  readFront,
  appOrigin,
}: ConfigInput): Config => {
  const inDefaultCurrency = (majorUnits: number): Money => ({
    amountMinor: majorToMinorUnits(majorUnits, minorUnits),
    currencyCode: DEFAULT_CURRENCY_CODE,
  });

  return {
    clients,
    features: {
      signup: isSignupEnabled,
      referralCodes: isReferralProgramOn,
      signInServices,
    },
    media: { readFront: toReadFront(readFront) },
    attachments: {
      maxSizeBytes: MAX_ATTACHMENT_BYTES,
      maxFilesPerMessage: null,
      maxNameLength: MAX_ATTACHMENT_NAME_LENGTH,
      mediaTypes: [...CHAT_ATTACHMENT_MEDIA_TYPES],
      textExtensions: [...TEXT_ATTACHMENT_EXTENSIONS],
    },
    legal: {
      offerUrl: `${appOrigin}/legal/offer`,
      privacyUrl: `${appOrigin}/legal/privacy`,
    },
    bonuses: {
      welcome: inDefaultCurrency(WELCOME_GRANT_MAJOR_UNITS),
      emailConfirm: inDefaultCurrency(EMAIL_CONFIRM_BONUS_MAJOR_UNITS),
      onboardingQuiz: inDefaultCurrency(ONBOARDING_QUIZ_BONUS_MAJOR_UNITS),
    },
    topup: {
      minimum: inDefaultCurrency(TOPUP_MIN_MAJOR_UNITS),
      maximum: inDefaultCurrency(TOPUP_MAX_MAJOR_UNITS),
      presets: TOPUP_PRESETS_MAJOR_UNITS.map(inDefaultCurrency),
    },
  };
};
