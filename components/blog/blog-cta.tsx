"use client";

import { track } from "@/client/shared/analytics/analytics";
import type { SignupPlacement } from "@/components/analytics/tracked-link";
import { useTranslations } from "@/lib/i18n/translate";
import { NEW_USER_BONUS_TERMS_RU } from "@/lib/marketing/landing-content";

type BlogCtaProps = {
  /** `developers` points to the API hub; the default is the chat sign-up. */
  variant?: "chat" | "developers";
};

const DEVELOPERS_HREF = "/developers";

const BLOG_PLACEMENT: SignupPlacement = "blog_cta";

const trackSignupClick = (): void => {
  track("signup_cta_clicked", { placement: BLOG_PLACEMENT });
};

/** Shared call-to-action shown on the blog index and articles. */
export const BlogCta = ({ variant = "chat" }: BlogCtaProps) => {
  const t = useTranslations("blog");

  if (variant === "developers") {
    return (
      <section className="blog-cta">
        <div className="blog-cta-inner">
          <h2>{t("cta.developers.title")}</h2>
          <p>{t("cta.developers.text")}</p>
          <a className="blog-btn" href={DEVELOPERS_HREF}>
            {t("cta.developers.button")}
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="blog-cta">
      <div className="blog-cta-inner">
        <h2>{t("cta.title")}</h2>
        <p>{t("cta.text", { bonusOffer: NEW_USER_BONUS_TERMS_RU })}</p>
        <a className="blog-btn" href="/register" onClick={trackSignupClick}>
          {t("cta.button")}
        </a>
      </div>
    </section>
  );
};
