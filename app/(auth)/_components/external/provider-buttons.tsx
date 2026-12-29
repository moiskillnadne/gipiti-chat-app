"use client";

import { type MouseEvent, useEffect, useState } from "react";

import { track } from "@/client/shared/analytics/analytics";
import {
  VkIdIcon,
  YandexIdLogo,
} from "@/components/auth/external-provider-icons";
import { buildExternalSignInStartPath } from "@/lib/auth/external-sign-in-paths";
import { getSafeRedirectPath } from "@/lib/auth/safe-redirect-path";
import { useTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

import styles from "./external.module.css";

const CALLBACK_URL_PARAM = "callbackUrl";

/** A press that opens the service in this tab. */
const isPlainClick = (event: MouseEvent): boolean =>
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** The page's `callbackUrl`, read in the browser like the email form does. */
const useReturnTo = (): string | null => {
  const [returnTo, setReturnTo] = useState<string | null>(null);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get(
      CALLBACK_URL_PARAM
    );
    if (value) {
      setReturnTo(getSafeRedirectPath(value, window.location.origin));
    }
  }, []);

  return returnTo;
};

/**
 * «Войти с помощью» and the buttons. They are plain links: the start address
 * must never be prefetched or fetched.
 */
export function ProviderButtons({
  providers,
}: {
  providers: readonly ExternalProviderId[];
}) {
  const t = useTranslations("auth.external");
  const returnTo = useReturnTo();
  const [opening, setOpening] = useState<ExternalProviderId | null>(null);

  useEffect(() => {
    // Back from the service out of the back/forward cache.
    const reset = (): void => setOpening(null);
    window.addEventListener("pageshow", reset);

    return () => window.removeEventListener("pageshow", reset);
  }, []);

  const handleClick = (
    event: MouseEvent<HTMLAnchorElement>,
    provider: ExternalProviderId
  ): void => {
    if (opening) {
      event.preventDefault();
      return;
    }
    track("sign_in_provider_clicked", { provider });
    if (isPlainClick(event)) {
      setOpening(provider);
    }
  };

  return (
    <>
      <output className={`${styles.caption} ${opening ? styles.opening : ""}`}>
        {opening ? (
          <span key="opening">
            {t("opening", { service: t(`services.${opening}`) })}
          </span>
        ) : (
          <span key="heading">{t("signInWithHeading")}</span>
        )}
      </output>
      <div className={providers.length > 1 ? styles.pair : styles.single}>
        {providers.map((provider) => (
          <a
            aria-disabled={opening !== null && opening !== provider}
            aria-label={t("signInWith", {
              service: t(`services.${provider}`),
            })}
            className={`${styles.provider} ${styles[provider]}`}
            href={buildExternalSignInStartPath(provider, { returnTo })}
            key={provider}
            onClick={(event) => handleClick(event, provider)}
            rel="nofollow"
          >
            {provider === "yandex" ? (
              <YandexIdLogo />
            ) : (
              <>
                <VkIdIcon />
                <span>{t("services.vk")}</span>
              </>
            )}
          </a>
        ))}
      </div>
    </>
  );
}
