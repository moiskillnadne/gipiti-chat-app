"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { CancelFlowDialog } from "@/app/account/subscription/_components/cancel-flow-dialog";
import type { CancelDialogData } from "@/app/account/subscription/_components/manage-types";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";
import { useReturnFocus } from "./use-return-focus";

export function CancelRow({
  data,
  note,
}: {
  data: CancelDialogData;
  note: string;
}) {
  const t = useTranslations("account.subscription");
  const [isOpen, setIsOpen] = useState(false);
  const { openerRef, rememberOpening, restoreFocus } = useReturnFocus();

  return (
    <section className="flex flex-col gap-2">
      <SettingsGroup>
        <SettingsRow
          action={{
            buttonRef: openerRef,
            onClick: () => {
              rememberOpening();
              setIsOpen(true);
            },
          }}
          icon={<X />}
          isDanger
          label={t("cancel")}
        />
      </SettingsGroup>
      <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">{note}</p>
      <CancelFlowDialog
        data={data}
        isOpen={isOpen}
        onCloseAutoFocus={restoreFocus}
        onOpenChange={setIsOpen}
      />
    </section>
  );
}
