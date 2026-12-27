"use client";

import type { ApiKeyDto } from "@/client/shared/api/types";
import { KeyDetailsDialog } from "./key-details-dialog";
import { RevokeKeyDialog } from "./revoke-key-dialog";

/** Which dialog about an existing key is open. */
export type KeyDialogState =
  | { kind: "closed" }
  | { kind: "details"; keyId: string }
  | { kind: "revoke"; keyId: string };

type KeyDialogsProps = {
  dialog: KeyDialogState;
  items: readonly ApiKeyDto[];
  minorUnits: number;
  currencyCode: string;
  now: Date;
  onChange: (dialog: KeyDialogState) => void;
  /** Called once a key has been revoked from here. */
  onRevoked?: () => void;
};

/**
 * The details and revoke dialogs. They look the key up in the current list,
 * so a key that vanished (revoked elsewhere) simply closes its dialog.
 */
export function KeyDialogs({
  dialog,
  items,
  minorUnits,
  currencyCode,
  now,
  onChange,
  onRevoked,
}: KeyDialogsProps) {
  if (dialog.kind === "closed") {
    return null;
  }
  const apiKey = items.find((item) => item.id === dialog.keyId);
  if (!apiKey) {
    return null;
  }
  const close = () => onChange({ kind: "closed" });

  if (dialog.kind === "details") {
    return (
      <KeyDetailsDialog
        apiKey={apiKey}
        currencyCode={currencyCode}
        minorUnits={minorUnits}
        now={now}
        onClose={close}
        onRevoke={() => onChange({ kind: "revoke", keyId: apiKey.id })}
      />
    );
  }

  return (
    <RevokeKeyDialog apiKey={apiKey} onClose={close} onRevoked={onRevoked} />
  );
}
