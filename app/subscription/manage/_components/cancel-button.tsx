"use client";

import { useState } from "react";
import { CancelFlowDialog } from "@/app/account/subscription/_components/cancel-flow-dialog";
import type { CancelDialogData } from "@/app/account/subscription/_components/manage-types";
import dash from "@/components/billing/dashboard.module.css";
import { useTranslations } from "@/lib/i18n/translate";

type CancelButtonProps = {
  data: CancelDialogData;
};

export function CancelButton({ data }: CancelButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const t = useTranslations("auth.subscription.manage.strip");

  return (
    <>
      <button
        className={`${dash.btn} ${dash.btnDanger} ${dash.btnSm}`}
        onClick={() => setIsOpen(true)}
        type="button"
      >
        {t("cancelButton")}
      </button>
      <CancelFlowDialog data={data} isOpen={isOpen} onOpenChange={setIsOpen} />
    </>
  );
}
