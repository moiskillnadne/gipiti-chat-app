"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { SECTION_TITLE_ID } from "@/app/account/_components/section-header";
import type { IntegrationDto } from "@/client/shared/api/types";

export type DisconnectDialog = {
  /** Kept while the dialog closes, so that its text stays. */
  leaving: IntegrationDto | null;
  isOpen: boolean;
  open: (integration: IntegrationDto, opener: HTMLButtonElement) => void;
  setIsOpen: (isOpen: boolean) => void;
  confirm: () => Promise<void>;
  restoreFocus: (event: Event) => void;
};

export const useDisconnectDialog = (
  disconnect: (provider: string) => Promise<boolean>
): DisconnectDialog => {
  const router = useRouter();
  const [leaving, setLeaving] = useState<IntegrationDto | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  return {
    leaving,
    isOpen,
    open: (integration, opener): void => {
      openerRef.current = opener;
      setLeaving(integration);
      setIsOpen(true);
    },
    setIsOpen,
    confirm: async (): Promise<void> => {
      if (leaving && (await disconnect(leaving.provider))) {
        setIsOpen(false);
        // The account's column names the number of connected services.
        router.refresh();
      }
    },
    // A finished disconnect has removed the button that opened the dialog.
    restoreFocus: (event: Event): void => {
      event.preventDefault();
      if (openerRef.current?.isConnected) {
        openerRef.current.focus();
        return;
      }
      document.getElementById(SECTION_TITLE_ID)?.focus();
    },
  };
};
