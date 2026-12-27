"use client";

import manage from "@/app/account/_components/manage.module.css";
import tu from "@/app/account/_components/top-up.module.css";
import type { ApiKeyDto } from "@/client/shared/api/types";
import {
  BanIcon,
  ShieldIcon,
  WarnTriangleIcon,
} from "@/components/api-docs/key-icons";
import dash from "@/components/billing/dashboard.module.css";
import { useTranslations } from "@/lib/i18n/translate";
import { KeyDialogFrame } from "./key-dialog-frame";
import { useRevokeApiKey } from "./use-revoke-api-key";

type RevokeKeyDialogProps = {
  apiKey: ApiKeyDto;
  onClose: () => void;
  onRevoked?: () => void;
};

/**
 * Confirmation of a revoke, laid out like the cancel-subscription dialog: the
 * consequences as a list, the safe action on the left, the dangerous on the right.
 */
export function RevokeKeyDialog({
  apiKey,
  onClose,
  onRevoked,
}: RevokeKeyDialogProps) {
  const t = useTranslations("apiKeys.revoke");
  const { isRevoking, revoke } = useRevokeApiKey();

  const handleRevoke = async () => {
    const isRevoked = await revoke(apiKey.id, apiKey.name);
    if (isRevoked) {
      onRevoked?.();
      onClose();
    }
  };

  return (
    <KeyDialogFrame
      isCloseDisabled={isRevoking}
      onOpenChange={onClose}
      title={t("title", { name: apiKey.name })}
    >
      <div className={manage.conseq}>
        <div className={`${manage.conseqRow} ${manage.conseqWarn}`}>
          <WarnTriangleIcon />
          <span>{t("rowStop")}</span>
        </div>
        <div className={manage.conseqRow}>
          <BanIcon />
          <span>{t("rowIrreversible")}</span>
        </div>
        <div className={manage.conseqRow}>
          <ShieldIcon />
          <span>{t("rowSafe")}</span>
        </div>
      </div>

      <div className={manage.actions}>
        <button
          className={`${dash.btn} ${dash.btnOutline} ${manage.actionGrow}`}
          disabled={isRevoking}
          onClick={onClose}
          type="button"
        >
          {t("keep")}
        </button>
        <button
          className={`${dash.btn} ${dash.btnDanger} ${manage.actionGrow}`}
          disabled={isRevoking}
          onClick={handleRevoke}
          type="button"
        >
          {isRevoking ? t("revoking") : t("confirm")}
        </button>
      </div>
      <div className={tu.fine}>{t("fine")}</div>
    </KeyDialogFrame>
  );
}
