"use client";

import { useId } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { SettingsGroup } from "../../_components/settings-group";
import type { MethodsNote, MethodsView } from "../_lib/sign-in-methods";
import { PasswordMethodRow } from "./password-method-row";
import { ServiceRow } from "./service-row";

function Note({ note, id }: { note: MethodsNote; id: string }) {
  const t = useTranslations("account.security.methods");
  const tServices = useTranslations("auth.external.services");

  if (!note) {
    return null;
  }

  let text = t(note.kind === "add" ? "note" : "noteSeveral");
  if (note.kind === "last") {
    const service = tServices(note.provider);
    text = note.other
      ? t("noteLast", { service, other: tServices(note.other) })
      : t("noteLastNoOther", { service });
  }

  return (
    <p className="px-4 text-[13px] text-ink-3 leading-[1.45]" id={id}>
      {text}
    </p>
  );
}

export function MethodsGroup({
  view,
  email,
  onSetPassword,
  onDisconnect,
}: {
  view: MethodsView;
  email: string;
  onSetPassword: () => void;
  onDisconnect: (provider: ExternalProviderId) => void;
}) {
  const t = useTranslations("account.security.methods");
  const headingId = useId();
  const noteId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 className="px-4 text-ink-3 text-sm" id={headingId}>
        {t("heading")}
      </h2>
      <SettingsGroup>
        <PasswordMethodRow
          email={email}
          hasPassword={view.hasPassword}
          onSetPassword={onSetPassword}
        />
        {view.services.map((service) => (
          <ServiceRow
            key={service.provider}
            noteId={noteId}
            onDisconnect={() => onDisconnect(service.provider)}
            service={service}
          />
        ))}
      </SettingsGroup>
      <Note id={noteId} note={view.note} />
    </section>
  );
}
