import { FileText } from "lucide-react";

import { getTranslations } from "@/lib/i18n/translate";
import { NamedGroup } from "../../_components/named-group";
import { SettingsRow } from "../../_components/settings-row";

export async function DocumentsGroup() {
  const t = await getTranslations("account.security.documents");

  return (
    <NamedGroup title={t("heading")}>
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
    </NamedGroup>
  );
}
