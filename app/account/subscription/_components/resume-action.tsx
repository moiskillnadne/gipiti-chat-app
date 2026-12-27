"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import type { ResumeDialogData } from "@/app/account/subscription/_components/manage-types";
import { ResumeDialog } from "@/app/account/subscription/_components/resume-dialog";
import { useTranslations } from "@/lib/i18n/translate";
import { useReturnFocus } from "./use-return-focus";

export function ResumeAction({
  data,
  note,
}: {
  data: ResumeDialogData;
  note: string;
}) {
  const t = useTranslations("account.subscription");
  const [isOpen, setIsOpen] = useState(false);
  const { openerRef, rememberOpening, restoreFocus } = useReturnFocus();

  return (
    <section className="flex flex-col gap-2">
      <button
        className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-ink font-medium text-[15px] text-paper hover:bg-ink-2"
        onClick={() => {
          rememberOpening();
          setIsOpen(true);
        }}
        ref={openerRef}
        type="button"
      >
        <RefreshCw aria-hidden className="size-4" />
        <span>{t("resume")}</span>
      </button>
      <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">{note}</p>
      <ResumeDialog
        data={data}
        isOpen={isOpen}
        onCloseAutoFocus={restoreFocus}
        onOpenChange={setIsOpen}
      />
    </section>
  );
}
