import { getTranslations } from "@/lib/i18n/server-translate";
import { isEditionNoticeDue } from "@/lib/legal/edition-notice";

import type { EditionNoticeTexts } from "./edition-notice-frame";

/**
 * The texts of the notice about a new edition, or null when there is nothing to
 * tell. A layout asks with the notice's cookie, so a closed notice never flashes.
 */
export const loadEditionNotice = async (
  closedEditionId: string | undefined
): Promise<EditionNoticeTexts | null> => {
  if (!isEditionNoticeDue(closedEditionId, new Date())) {
    return null;
  }
  const t = await getTranslations("editionNotice");

  return {
    beforeOffer: t("beforeOffer"),
    offerLink: t("offerLink"),
    betweenLinks: t("betweenLinks"),
    privacyLink: t("privacyLink"),
    afterPrivacy: t("afterPrivacy"),
    close: t("close"),
  };
};
