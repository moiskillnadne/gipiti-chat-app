import { type FormEvent, useRef, useState } from "react";

import { submitSignInEmail } from "@/app/(auth)/external-sign-in-actions";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import { formatCountdown, readSendResult } from "./code-step-logic";
import { leaveToLogin } from "./leave-to-login";

/** An address with a domain that has a dot; the server checks the rest. */
const WHOLE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type EmailError =
  | { key: "email.invalid" | "code.tooManyLetters" | "code.sendFailed" }
  | { key: "failed" }
  | { key: "code.resendIn"; time: string };

export const useEmailStep = ({
  provider,
  initialEmail,
  onSent,
}: {
  provider: ExternalProviderId;
  initialEmail: string;
  onSent: (email: string, resendInSeconds: number) => void;
}) => {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<EmailError | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isLocked = useRef(false);

  const show = (next: EmailError): void => {
    setError(next);
    setIsBusy(false);
    isLocked.current = false;
    inputRef.current?.focus();
  };

  const send = async (address: string): Promise<void> => {
    try {
      const outcome = readSendResult(
        await submitSignInEmail({ email: address })
      );
      if (outcome.kind === "sent") {
        onSent(address, outcome.resendInSeconds);
      } else if (outcome.kind === "return") {
        window.location.assign(outcome.redirectTo);
      } else if (outcome.kind === "leave") {
        leaveToLogin(outcome.code, provider);
      } else if (outcome.kind === "wait") {
        const time = formatCountdown(outcome.resendInSeconds);
        show({ key: "code.resendIn", time });
      } else if (outcome.kind === "invalidEmail") {
        show({ key: "email.invalid" });
      } else {
        show({
          key: outcome.error === "failed" ? "failed" : `code.${outcome.error}`,
        });
      }
    } catch {
      show({ key: "failed" });
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (isLocked.current) {
      return;
    }
    const address = email.trim();
    if (!WHOLE_EMAIL.test(address)) {
      show({ key: "email.invalid" });
      return;
    }
    isLocked.current = true;
    setIsBusy(true);
    setError(null);
    send(address);
  };

  const changeEmail = (next: string): void => {
    setEmail(next);
    setError(null);
  };

  return { email, changeEmail, error, isBusy, inputRef, submit };
};
