import { FileText } from "lucide-react";

import { getTranslations } from "@/lib/i18n/translate";
import { SettingsRow } from "../../_components/settings-row";
import { SecurityGroup } from "./security-group";

export async function DocumentsGroup() {
  const t = await getTranslations("account.security.documents");

  return (
    <SecurityGroup title={t("heading")}>
      <SettingsRow
        action={{ href: "/legal/offer" }}
        icon={<FileText />}
        label={t("offer")}
      />
      <SettingsRow
        action={{ href: "/legal/privacy" }}
        icon={<FileText />}
        label={t("privacy")}
      />
    </SecurityGroup>
  );
}
