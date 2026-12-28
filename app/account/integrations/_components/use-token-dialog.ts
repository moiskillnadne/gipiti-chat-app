"use client";

import { useRouter } from "next/navigation";
import { type RefObject, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { INTEGRATIONS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { IntegrationDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import { restoreDialogFocus } from "./use-disconnect-dialog";

export type TokenDialogState = {
  /** Kept while the dialog closes, so that its text stays. */
  target: IntegrationDto | null;
  isOpen: boolean;
  /** A secret: held only while the dialog is open. */
  token: string;
  isPending: boolean;
  /** The service did not take the token. */
  isRefused: boolean;
  inputRef: RefObject<HTMLInputElement>;
  open: (integration: IntegrationDto, opener: HTMLButtonElement) => void;
  close: () => void;
  setToken: (token: string) => void;
  submit: () => Promise<void>;
  restoreFocus: (event: Event) => void;
};

export const useTokenDialog = (
  showError: (error: unknown) => void
): TokenDialogState => {
  const t = useTranslations("integrations");
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const [target, setTarget] = useState<IntegrationDto | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [token, setToken] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [isRefused, setIsRefused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  const forget = (): void => {
    setToken("");
    setIsRefused(false);
  };

  const close = (): void => {
    if (isPending) {
      return;
    }
    forget();
    setIsOpen(false);
  };

  const submit = async (): Promise<void> => {
    if (!(target && token.trim()) || isPending) {
      return;
    }
    setIsPending(true);
    setIsRefused(false);
    try {
      await api.me.integrations.connectWithToken({
        provider: target.provider,
        token,
      });
      // Before the dialog closes: its focus goes where the list now allows.
      await mutate(INTEGRATIONS_SWR_KEY);
      forget();
      setIsOpen(false);
      toast.success(t("connectedNotice", { name: target.name }));
      // The account's column names the number of connected services.
      router.refresh();
    } catch (error) {
      // The token is all that was sent, so a 400 is about it.
      if (getApiErrorCode(error) === "BAD_REQUEST") {
        setIsRefused(true);
        inputRef.current?.focus();
      } else {
        showError(error);
      }
    } finally {
      setIsPending(false);
    }
  };

  return {
    target,
    isOpen,
    token,
    isPending,
    isRefused,
    inputRef,
    open: (integration, opener): void => {
      openerRef.current = opener;
      forget();
      setTarget(integration);
      setIsOpen(true);
    },
    close,
    setToken: (nextToken): void => {
      setToken(nextToken);
      setIsRefused(false);
    },
    submit,
    restoreFocus: (event): void => {
      restoreDialogFocus(event, openerRef.current);
    },
  };
};
