"use client";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useTranslations } from "@/lib/i18n/translate";

import { TokenForm } from "./token-form";
import type { TokenDialogState } from "./use-token-dialog";

const STEP_KEYS = {
  mpstats: "token.steps.mpstats",
  yandex_disk: "token.steps.yandex_disk",
} as const;

/** For a link that does not lead to the service itself. */
const LINK_KEYS = {
  yandex_disk: "token.getToken",
} as const;

/** For a token that is revoked somewhere else than in the service. */
const NOTE_KEYS = {
  yandex_disk: "notes.yandex_disk",
} as const;

/** Where to take the token of a service, and the field to paste it into. */
export function TokenDialog({ dialog }: { dialog: TokenDialogState }) {
  const t = useTranslations("integrations");
  const { target } = dialog;
  if (!target) {
    return null;
  }
  const { provider, name, tokenPageUrl } = target;
  const steps = Object.hasOwn(STEP_KEYS, provider)
    ? t(STEP_KEYS[provider as keyof typeof STEP_KEYS])
    : null;
  const linkKey = Object.hasOwn(LINK_KEYS, provider)
    ? LINK_KEYS[provider as keyof typeof LINK_KEYS]
    : "token.open";
  const noteKey = Object.hasOwn(NOTE_KEYS, provider)
    ? NOTE_KEYS[provider as keyof typeof NOTE_KEYS]
    : undefined;

  return (
    <AlertDialog
      onOpenChange={(nextIsOpen) => {
        if (!nextIsOpen) {
          dialog.close();
        }
      }}
      open={dialog.isOpen}
    >
      <AlertDialogContent
        {...(steps ? {} : { "aria-describedby": undefined })}
        className="max-h-[86dvh] w-[calc(100vw-2rem)] overflow-y-auto rounded-[16px] sm:rounded-[16px]"
        onCloseAutoFocus={dialog.restoreFocus}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dialog.inputRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t("token.title", { name })}</AlertDialogTitle>
          {steps ? (
            <AlertDialogDescription className="whitespace-pre-line text-left">
              {steps}
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {tokenPageUrl ? (
          <a
            className="inline-flex min-h-11 items-center self-start justify-self-start font-medium text-sm underline underline-offset-4"
            href={tokenPageUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t(linkKey, { name })}
          </a>
        ) : null}
        <TokenForm
          inputRef={dialog.inputRef}
          isPending={dialog.isPending}
          isRefused={dialog.isRefused}
          noteKey={noteKey}
          onChange={dialog.setToken}
          onSubmit={dialog.submit}
          serviceName={name}
          token={dialog.token}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}
