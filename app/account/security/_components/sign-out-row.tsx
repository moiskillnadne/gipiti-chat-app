"use client";

import { LogOut } from "lucide-react";
import { signOut, useSession } from "next-auth/react";

import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";

export function SignOutRow() {
  const t = useTranslations("account.security");
  const tCommon = useTranslations("common");
  const { status } = useSession();

  // As in the sidebar: while the session is still being read, that request
  // would set the cookie again after a sign-out and leave the user signed in.
  const handleSignOut = (): void => {
    if (status !== "authenticated") {
      toast({
        type: "error",
        description: tCommon("navigation.checkingAuthStatus"),
      });
      return;
    }
    signOut({ redirectTo: "/login" });
  };

  return (
    <SettingsGroup>
      <SettingsRow
        action={{ onClick: handleSignOut }}
        hasChevron={false}
        icon={<LogOut />}
        label={t("signOut")}
      />
    </SettingsGroup>
  );
}
