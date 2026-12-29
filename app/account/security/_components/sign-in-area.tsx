"use client";

import { useState } from "react";

import type { SignInMethodsDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { NamedGroup } from "../../_components/named-group";
import { isNoticeConsistent, type ReturnNotice } from "../_lib/return-notice";
import { buildMethodsView } from "../_lib/sign-in-methods";
import { ChangePasswordRow } from "./change-password-row";
import { DisconnectDialog } from "./disconnect-dialog";
import { EmailRow } from "./email-row";
import { LogoutEverywhereRow } from "./logout-everywhere-row";
import { MethodsGroup } from "./methods-group";
import { MethodsUnavailable } from "./methods-unavailable";
import {
  DangerNotice,
  ReturnNoticeBox,
  useCleanedAddress,
} from "./return-notice";
import { SetPasswordDialog } from "./set-password-dialog";
import { SignInGroup } from "./sign-in-group";
import { useDisconnect } from "./use-disconnect";
import { useSignInMethods } from "./use-sign-in-methods";

/**
 * The ways to sign in, the email and the sessions. The dialogs live here, so
 * that they outlive a row their own action removes.
 */
export function SignInArea({
  email,
  isEmailVerified,
  initialMethods,
  returnNotice,
}: {
  email: string;
  isEmailVerified: boolean;
  initialMethods: SignInMethodsDto | null;
  returnNotice: ReturnNotice | null;
}) {
  const t = useTranslations("account.security");
  const tServices = useTranslations("auth.external.services");
  const { methods, hasFailed, isUnread, refresh } =
    useSignInMethods(initialMethods);
  const disconnect = useDisconnect(refresh);
  const [isSettingPassword, setIsSettingPassword] = useState(false);
  // Held here: a later server render has no parameters to read it from.
  const [notice] = useState(returnNotice);
  useCleanedAddress();

  // While the change dialog opened from the unread layout is up, that layout
  // stays: a read that succeeds meanwhile would take the dialog with its row.
  const [isPasswordHeld, setIsPasswordHeld] = useState(false);
  const view = methods && !isPasswordHeld ? buildMethodsView(methods) : null;
  const connected = view?.services.find((service) => service.isConnected);
  // The refusal is said only while the list agrees with it.
  const isStillLast = view?.services.some(
    (service) => service.provider === disconnect.refused && service.isLastMethod
  );

  return (
    <>
      {notice && isNoticeConsistent(notice, view) && (
        <ReturnNoticeBox notice={notice} />
      )}
      {disconnect.refused && isStillLast && (
        <DangerNotice
          title={t("methods.noteLastNoOther", {
            service: tServices(disconnect.refused),
          })}
        />
      )}
      {view && !view.isShown && (
        <SignInGroup email={email} isEmailVerified={isEmailVerified} />
      )}
      {(!view || view.isShown) && (
        <>
          {view ? (
            <MethodsGroup
              email={email}
              onDisconnect={disconnect.open}
              onSetPassword={() => setIsSettingPassword(true)}
              view={view}
            />
          ) : (
            <MethodsUnavailable hasFailed={hasFailed} onRetry={refresh} />
          )}
          <NamedGroup
            note={t("logoutAll.note")}
            title={t("methods.sessionsHeading")}
          >
            <EmailRow email={email} isVerified={isEmailVerified} />
            {/* Without the list the password can still be changed. */}
            {(isUnread || isPasswordHeld) && (
              <ChangePasswordRow
                email={email}
                onOpenChange={setIsPasswordHeld}
              />
            )}
            <LogoutEverywhereRow
              connectedServices={view?.services
                .filter((service) => service.isConnected)
                .map((service) => tServices(service.provider))}
            />
          </NamedGroup>
        </>
      )}
      {view && <DisconnectDialog disconnect={disconnect} view={view} />}
      <SetPasswordDialog
        email={email}
        isOpen={isSettingPassword}
        onAlreadySet={refresh}
        onClose={() => setIsSettingPassword(false)}
        onDone={async () => {
          await refresh();
          setIsSettingPassword(false);
        }}
        serviceName={connected ? tServices(connected.provider) : null}
      />
    </>
  );
}
