"use client";

import { useState } from "react";
import { CreateKeyDialog } from "./create-key-dialog";
import { KeyCreatedDialog } from "./key-created-dialog";

/** What the "created" dialog needs. It is held in this component's state only. */
type CreatedSecret = { keyName: string; secret: string };

type CreateKeyFlowProps = {
  email: string | null;
  minorUnits: number;
  currencyCode: string;
  baseUrl: string;
  onClose: () => void;
  /** Called once the key exists, while its secret is still on screen. */
  onCreated?: () => void;
};

/**
 * Making a key: the form, then the one-time view of the secret. The parent
 * mounts this only while the flow is open, so closing it (unmounting) is what
 * drops the secret from memory: nothing else ever holds it.
 */
export function CreateKeyFlow({
  email,
  minorUnits,
  currencyCode,
  baseUrl,
  onClose,
  onCreated,
}: CreateKeyFlowProps) {
  const [created, setCreated] = useState<CreatedSecret | null>(null);

  if (created) {
    return (
      <KeyCreatedDialog
        baseUrl={baseUrl}
        keyName={created.keyName}
        onClose={onClose}
        secret={created.secret}
      />
    );
  }

  return (
    <CreateKeyDialog
      currencyCode={currencyCode}
      email={email}
      minorUnits={minorUnits}
      onClose={onClose}
      onCreated={({ key, secret }) => {
        setCreated({ keyName: key.name, secret });
        onCreated?.();
      }}
    />
  );
}
