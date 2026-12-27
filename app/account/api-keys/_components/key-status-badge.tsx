import styles from "@/components/api-docs/api-keys.module.css";
import { useTranslations } from "@/lib/i18n/translate";
import type { KeyStatus } from "../_lib/key-view";

const BADGE_BY_STATUS: Record<
  KeyStatus,
  { textKey: string; className: string }
> = {
  active: { textKey: "statusActive", className: styles.badgeOk },
  revoked: { textKey: "statusRevoked", className: styles.badgeBad },
  expired: { textKey: "statusExpired", className: styles.badgeBad },
  unknown: { textKey: "statusUnknown", className: styles.badgeMuted },
};

type KeyStatusBadgeProps = { status: KeyStatus };

export function KeyStatusBadge({ status }: KeyStatusBadgeProps) {
  const t = useTranslations("apiKeys.row");
  const badge = BADGE_BY_STATUS[status];

  return (
    <span className={`${styles.badge} ${badge.className}`}>
      {t(badge.textKey)}
    </span>
  );
}
