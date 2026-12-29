"use client";

import { track } from "@/client/shared/analytics/analytics";
import { useVerifyEmailAction } from "@/components/email-verification/use-verify-email-action";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { useTranslations } from "@/lib/i18n/translate";

type QuotaDialogProps = {
  isOpen: boolean;
  /** The account can still get the bonus for confirming the email. */
  isEmailBonusOffered: boolean;
  onOpenChange: (isOpen: boolean) => void;
};

/** "Not enough money" for a chat request. */
export const QuotaDialog = ({
  isOpen,
  isEmailBonusOffered,
  onOpenChange,
}: QuotaDialogProps) => {
  const t = useTranslations("chat");
  const tCommon = useTranslations("common");
  const verifyEmail = useVerifyEmailAction();

  const openTopUp = (): void => {
    track("paywall_cta_clicked", { surface: "quota_dialog", cta: "top_up" });
    window.location.href = "/account";
  };

  const confirmEmail = (): void => {
    track("paywall_cta_clicked", {
      surface: "quota_dialog",
      cta: "confirm_email",
    });
    verifyEmail();
  };

  return (
    <AlertDialog onOpenChange={onOpenChange} open={isOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("quota.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {isEmailBonusOffered
              ? t("quota.emailBonusDescription", {
                  amount: formatEmailBonusAmount(),
                })
              : t("quota.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {isEmailBonusOffered ? (
          // Three buttons: stacked on a phone, the main one on top.
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <AlertDialogCancel className="mt-0">
              {tCommon("buttons.close")}
            </AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "secondary" })}
              onClick={openTopUp}
            >
              {t("quota.upgradeButton")}
            </AlertDialogAction>
            <AlertDialogAction onClick={confirmEmail}>
              {t("quota.confirmEmailButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        ) : (
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("buttons.close")}</AlertDialogCancel>
            <AlertDialogAction onClick={openTopUp}>
              {t("quota.upgradeButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
};
