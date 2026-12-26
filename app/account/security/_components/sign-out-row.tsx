"use client";

import { LogOut } from "lucide-react";
import { useSession } from "next-auth/react";

import { signOutToLogin } from "@/components/sign-out-to-login";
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
  // "unauthenticated" is not refused: a failed read leaves the cookie valid.
  const handleSignOut = (): void => {
    if (status === "loading") {
      toast({
        type: "error",
        description: tCommon("navigation.checkingAuthStatus"),
      });
      return;
    }
    signOutToLogin();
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
