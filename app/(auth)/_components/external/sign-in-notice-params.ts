import {
  SIGN_IN_RESULT_CODES,
  type SignInResultCode,
} from "@/lib/auth/external-sign-in-paths";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

export type SignInNoticeData = {
  code: SignInResultCode;
  provider: ExternalProviderId | null;
};

/** The address parameters a return from a service leaves behind. */
export const SIGN_IN_NOTICE_PARAMS = ["signin", "via"] as const;

/** The one message that names no service. */
const CODES_WITHOUT_SERVICE: readonly SignInResultCode[] = ["expired"];

const PROVIDERS: Record<string, ExternalProviderId> = {
  yandex: "yandex",
  vk: "vk",
};

/** What `?signin=<code>&via=<provider>` says; null for anything unknown. */
export const parseSignInNotice = (
  signin: string | string[] | undefined,
  via: string | string[] | undefined
): SignInNoticeData | null => {
  const code = SIGN_IN_RESULT_CODES.find((known) => known === signin);
  const provider =
    typeof via === "string" && Object.hasOwn(PROVIDERS, via)
      ? PROVIDERS[via]
      : null;
  if (!(code && (provider || CODES_WITHOUT_SERVICE.includes(code)))) {
    return null;
  }

  return { code, provider };
};
