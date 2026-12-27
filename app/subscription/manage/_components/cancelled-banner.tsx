import type { ResumeDialogData } from "@/app/account/subscription/_components/manage-types";
import dash from "@/components/billing/dashboard.module.css";
import { InfoIcon } from "@/components/billing/icons";
import { getTranslations } from "@/lib/i18n/translate";
import { ResumeButton } from "./resume-button";

type CancelledBannerProps = {
  dateFull: string;
  subAmount: string;
  topupAmount: string | null;
  resumeData: ResumeDialogData;
};

export async function CancelledBanner({
  dateFull,
  subAmount,
  topupAmount,
  resumeData,
}: CancelledBannerProps) {
  const t = await getTranslations("auth.subscription.manage.banner");

  return (
    <div
      className={`${dash.banner} ${dash.bannerCancelled} ${dash.marginBottom16}`}
    >
      <InfoIcon className={dash.bannerIcon} />
      <div className={dash.bannerBody}>
        <b>{t("title", { date: dateFull })}</b>
        <span>
          {topupAmount === null
            ? t("bodyNoTopup", { subAmount })
            : t("body", { subAmount, topupAmount })}
        </span>
      </div>
      <div className={dash.bannerActions}>
        <ResumeButton data={resumeData} label={t("resume")} variant="outline" />
      </div>
    </div>
  );
}
