import { checkServiceLinkedNoticeRateLimit } from "@/server/http/rate-limit";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

const SERVICE_NAMES: Record<ExternalProviderId, string> = {
  yandex: "Яндекс ID",
  vk: "VK ID",
};

/**
 * Tells the account's address that a way in was added to it, so that a way
 * added by someone else is noticed. Call it after the commit, and only for an
 * account with a confirmed address: anyone can register with somebody else's.
 * A failure is logged and changes nothing.
 */
export const notifyServiceLinked = async (
  email: string,
  provider: ExternalProviderId
): Promise<void> => {
  try {
    if (!(await checkServiceLinkedNoticeRateLimit(email)).success) {
      return;
    }
    // Loaded on first use, as in `sign-in-code.ts`.
    const { sendSignInServiceLinkedEmail } = await import(
      "@/server/modules/email/send-sign-in-service-linked"
    );
    await sendSignInServiceLinkedEmail({
      email,
      service: SERVICE_NAMES[provider],
    });
  } catch (error) {
    console.error("[external-sign-in] the link notice failed", {
      provider,
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
};
