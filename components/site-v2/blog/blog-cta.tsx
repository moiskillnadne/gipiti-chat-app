import type { ReactElement } from "react";
import { BlogSignupLink } from "@/components/blog/blog-signup-link";
import band from "@/components/site-v2/cta-band.module.css";
import shared from "@/components/site-v2/shared.module.css";
import type { BlogCtaVariant } from "@/lib/blog/cta-variant";
import { getTranslations } from "@/lib/i18n/translate";
import { DEVELOPERS_PATH } from "@/lib/marketing/developers-config";
import { NEW_USER_BONUS_TERMS_RU } from "@/lib/marketing/landing-content";
import styles from "./index.module.css";

/**
 * `CtaBand` of the shell with plain `<a>` links: sign-up from the blog loads as
 * a full page.
 */
export const BlogCtaBand = async ({
  variant = "chat",
}: {
  variant?: BlogCtaVariant;
}): Promise<ReactElement> => {
  const t = await getTranslations("blog.cta");
  const isForDevelopers = variant === "developers";
  const className = `${shared.button} ${band.action}`;

  return (
    <div className={`${shared.wrap} ${styles.cta}`}>
      <section className={band.band} data-section="cta">
        <div>
          <h2>{isForDevelopers ? t("developers.title") : t("title")}</h2>
          <p>
            {isForDevelopers
              ? t("developers.text")
              : t("text", { bonusOffer: NEW_USER_BONUS_TERMS_RU })}
          </p>
        </div>
        {isForDevelopers ? (
          <a className={className} href={DEVELOPERS_PATH}>
            {t("developers.button")}
          </a>
        ) : (
          <BlogSignupLink className={className} label={t("button")} />
        )}
      </section>
    </div>
  );
};
