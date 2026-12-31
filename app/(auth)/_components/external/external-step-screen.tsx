"use client";

import { useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { CodeStep } from "./code-step";
import { ConfirmStep } from "./confirm-step";
import { EmailStep } from "./email-step";
import styles from "./external.module.css";
import type { SignInStepData } from "./load-step-for-page";
import type { AuthLook } from "./sign-in-options";
import { StepHeading } from "./step-heading";
import { toStepView } from "./step-view";
import { WipeWarning } from "./wipe-warning";

/**
 * What `/login/confirm` and `/login/email` show, in both versions. It keeps the
 * step it was opened with and moves on by itself: the page renders again after
 * an action, when the attempt may be spent already.
 */
export function ExternalStepScreen({
  step,
  look,
}: {
  step: SignInStepData;
  look: AuthLook;
}) {
  const t = useTranslations("auth.external");
  const [view, setView] = useState(() => toStepView(step));
  // Kept like the step: the page renders again when the attempt may be spent.
  const [isApp] = useState(() => step.status !== "none" && step.isApp === true);

  if (!view) {
    return null;
  }
  const { provider } = view;
  const service = t(`services.${provider}`);
  const className = `${styles.step} ${styles[look]}`;

  if (view.kind === "email") {
    return (
      <div className={className}>
        <StepHeading
          leadKey="email.lead"
          service={service}
          title={t("email.title")}
        />
        <EmailStep
          initialEmail={view.email}
          isApp={isApp}
          key="email"
          // Back from the code to correct the address.
          onSent={(email, resendInSeconds) =>
            setView({
              kind: "code",
              provider,
              email,
              isEmailFromService: false,
              needsWipeWarning: false,
              hasLiveCode: true,
              codeProblem: null,
              resendInSeconds,
              canResend: true,
            })
          }
          provider={provider}
          shouldAutoFocus={view.email !== ""}
        />
      </div>
    );
  }

  if (view.kind === "confirm") {
    return (
      <div className={className}>
        <StepHeading
          // With a warning the focus goes there instead.
          isFocused={!view.needsWipeWarning}
          key="confirm"
          service={service}
          title={t(
            view.needsWipeWarning ? "code.existingTitle" : "code.finishTitle"
          )}
        />
        <ConfirmStep
          isApp={isApp}
          needsWipeWarning={view.needsWipeWarning}
          provider={provider}
        />
      </div>
    );
  }

  // A service names the address only of an account that exists.
  const { isEmailFromService, hasLiveCode } = view;
  const lead = isEmailFromService ? "code.existingLead" : "code.lead";

  return (
    <div className={className}>
      <StepHeading
        email={view.email}
        leadKey={hasLiveCode ? lead : `${lead}NoCode`}
        service={service}
        title={t(isEmailFromService ? "code.existingTitle" : "code.title")}
      />
      {view.needsWipeWarning && <WipeWarning moment="beforeCode" />}
      <CodeStep
        canResend={view.canResend}
        codeProblem={view.codeProblem}
        isApp={isApp}
        key={view.email}
        needsWipeWarning={view.needsWipeWarning}
        onChangeEmail={
          isEmailFromService
            ? undefined
            : () => setView({ kind: "email", provider, email: view.email })
        }
        onConfirmNeeded={() =>
          setView({ kind: "confirm", provider, needsWipeWarning: true })
        }
        provider={provider}
        resendInSeconds={view.resendInSeconds}
      />
    </div>
  );
}
