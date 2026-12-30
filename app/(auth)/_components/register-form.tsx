"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useActionState, useEffect, useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import { AUTH_FORM_FIELD_IDS, AuthForm } from "@/components/auth-form";
import { SubmitButton } from "@/components/submit-button";
import { useTranslations } from "@/lib/i18n/translate";
import { getRegisterFormError } from "../_lib/form-errors";
import { useAuthFormError } from "../_lib/use-auth-form-error";
import { type RegisterActionState, register } from "../actions";
import { RegisterConsent } from "./register-consent";

const REGISTER_ERROR_ID = "register-form-error";

// Both versions of `/register` render this; only what surrounds it differs.
// No `<Suspense>` here: the form must be part of the first HTML chunk. Under a
// boundary that suspends on the server, React streams the form into a hidden
// element next to a fallback and, when the session request resolves before
// the swap, renders a second copy on the client (GIPITI-229).
export function RegisterForm({
  hasProviders = false,
}: {
  /** Buttons of sign-in services, and the consent, stand above the form. */
  hasProviders?: boolean;
}) {
  const t = useTranslations("auth.register");
  const router = useRouter();

  const [isSuccessful, setIsSuccessful] = useState(false);

  // navigator is client-only; read it after mount and submit via a hidden field
  // so the registration action can persist the user's preferred language.
  const [browserLanguage, setBrowserLanguage] = useState("");

  useEffect(() => {
    setBrowserLanguage(navigator.language);
  }, []);

  const errorControls = useAuthFormError({
    errorId: REGISTER_ERROR_ID,
    fieldIds: AUTH_FORM_FIELD_IDS,
  });

  const [state, formAction] = useActionState<RegisterActionState, FormData>(
    (previousState, formData) =>
      errorControls.runAction(
        () => register(previousState, formData),
        getRegisterFormError,
        previousState
      ),
    { status: "idle" }
  );

  const { update: updateSession } = useSession();

  const hasStartedSignup = useRef(false);

  const handleInput = (): void => {
    if (!hasStartedSignup.current) {
      hasStartedSignup.current = true;
      track("signup_started", {});
    }
  };

  // Each submission yields a new state object; the ref keeps a re-run of the
  // effect (Strict Mode, re-render) from reporting the same result twice.
  const lastTrackedState = useRef<RegisterActionState | null>(null);

  useEffect(() => {
    if (lastTrackedState.current === state) {
      return;
    }
    lastTrackedState.current = state;

    if (state.status === "success") {
      track("signup_completed", { method: "email" });
    } else if (state.status !== "idle" && state.status !== "in_progress") {
      track("signup_failed", { reason: state.status, method: "email" });
    }
  }, [state]);

  useEffect(() => {
    // Failures are shown inline by `errorControls`.
    if (isSuccessful || state.status !== "success") {
      return;
    }

    setIsSuccessful(true);

    updateSession().finally(() => {
      router.replace("/chat");
    });
  }, [router, state.status, isSuccessful, updateSession]);

  return (
    <AuthForm
      action={formAction}
      errorControls={errorControls}
      mode="register"
      onInput={handleInput}
      shouldAutoFocus={!hasProviders}
    >
      <input name="language" type="hidden" value={browserLanguage} />
      <SubmitButton isSuccessful={isSuccessful}>
        {t("signUpButton")}
      </SubmitButton>
      {!hasProviders && <RegisterConsent />}
      <p className="mt-2 text-center text-gray-600 text-sm">
        {t("hasAccount")}{" "}
        <Link
          className="font-semibold text-gray-800 hover:underline"
          href="/login"
        >
          {t("signInLink")}
        </Link>
      </p>
    </AuthForm>
  );
}
