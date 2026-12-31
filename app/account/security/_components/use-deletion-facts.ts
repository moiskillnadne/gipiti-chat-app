"use client";

import { useState } from "react";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type { MoneyDto } from "@/client/shared/api/types";
import { toForfeit } from "../_lib/account-deletion";

/** What the warning needs to know, read each time the dialog opens. */
export type DeletionFacts =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; forfeit: MoneyDto | null; hasPassword: boolean };

export const useDeletionFacts = ({
  onSessionLost,
}: {
  /** Resolves to `false` when retrying still makes sense. */
  onSessionLost: () => Promise<boolean>;
}) => {
  const [facts, setFacts] = useState<DeletionFacts>({ status: "loading" });

  const load = async (): Promise<void> => {
    setFacts({ status: "loading" });
    try {
      const [{ balance }, { hasPassword }] = await Promise.all([
        api.me.billing.balance.get(),
        api.me.signInMethods.list(),
      ]);
      setFacts({
        status: "ready",
        forfeit: toForfeit(balance?.total),
        hasPassword,
      });
    } catch (error) {
      // No session: retrying cannot help.
      if (
        getApiErrorCode(error) === "UNAUTHORIZED" &&
        (await onSessionLost())
      ) {
        return;
      }
      console.error("[account-deletion] facts not loaded", error);
      setFacts({ status: "failed" });
    }
  };

  return {
    facts,
    load,
    setForfeit: (forfeit: MoneyDto | null): void => {
      setFacts((current) =>
        current.status === "ready" ? { ...current, forfeit } : current
      );
    },
    setHasPassword: (): void => {
      setFacts((current) =>
        current.status === "ready" ? { ...current, hasPassword: true } : current
      );
    },
  };
};
