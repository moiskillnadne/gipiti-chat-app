"use client";

import { useEffect, useRef } from "react";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { getOperationsPageKey } from "../spending/operations/_components/use-operations";

const SOURCES = [null, "chat", "api"] as const;

const isSpendingKey = (key: unknown): boolean =>
  Array.isArray(key) && key[2] === "billing" && key[3] === "spending";

/**
 * A top-up or a bonus taken in the column refreshes the server components,
 * which hand down a new balance; what the section beside it read before is
 * then read again.
 */
export function RevalidateOnBalanceChange({
  balanceSignature,
}: {
  balanceSignature: string;
}) {
  const { mutate } = useSWRConfig();
  const seenSignature = useRef(balanceSignature);

  useEffect(() => {
    if (seenSignature.current === balanceSignature) {
      return;
    }
    seenSignature.current = balanceSignature;
    mutate(isSpendingKey);
    for (const source of SOURCES) {
      mutate(unstable_serialize(getOperationsPageKey(source)));
    }
  }, [balanceSignature, mutate]);

  return null;
}
