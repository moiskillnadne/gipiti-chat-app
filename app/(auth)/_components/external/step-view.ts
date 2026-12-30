import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import type { SignInStepData } from "./load-step-for-page";

type CodeView = Extract<SignInStepData, { status: "code" }>;

export type StepView =
  | { kind: "email"; provider: ExternalProviderId; email: string }
  | ({ kind: "code" } & Omit<CodeView, "status">)
  | {
      kind: "confirm";
      provider: ExternalProviderId;
      needsWipeWarning: boolean;
    };

/** The screen a step opens with; null when there is nothing to finish. */
export const toStepView = (step: SignInStepData): StepView | null => {
  if (step.status === "none") {
    return null;
  }
  if (step.status === "email") {
    return { kind: "email", provider: step.provider, email: "" };
  }
  if (step.status === "confirm") {
    const { status: kind, ...confirm } = step;

    return { kind, ...confirm };
  }
  const { status, ...rest } = step;

  return { kind: status, ...rest };
};
