import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import { SupportLink } from "@/components/support-link";
import { getTranslations } from "@/lib/i18n/translate";
import { landingV2Header } from "@/lib/marketing/landing-v2-content";
import type { AuthMedia } from "@/lib/marketing/site-v2-auth-content";

import shared from "../shared.module.css";
import styles from "./auth.module.css";
import { AuthMediaColumn } from "./auth-media";

type AuthShellProps = {
  /** Absent when the children head the page themselves. */
  title?: string;
  lead?: string;
  /** Stands between the heading and the form, in its own look. */
  intro?: ReactNode;
  media: AuthMedia;
  children: ReactNode;
};

/**
 * A new auth page: the form's column and the picture beside it. No site header
 * or footer, so nothing leads away from the form but the name.
 */
export const AuthShell = async ({
  title,
  lead,
  intro,
  media,
  children,
}: AuthShellProps): Promise<ReactElement> => {
  const tSupport = await getTranslations("legal.support");

  return (
    <div className={`${shared.page} ${styles.split}`}>
      <div className={styles.column}>
        <Link className={styles.brand} href="/" prefetch={false}>
          {landingV2Header.brand}
        </Link>
        <main className={styles.content}>
          {title ? (
            <>
              <h1>{title}</h1>
              {lead && <p className={styles.lead}>{lead}</p>}
              {intro}
              <div
                className={
                  intro ? `${styles.form} ${styles.afterIntro}` : styles.form
                }
              >
                {children}
              </div>
            </>
          ) : (
            children
          )}
        </main>
        <footer className={styles.support}>
          <SupportLink
            linkText={tSupport("linkText")}
            text={tSupport("needHelp")}
          />
        </footer>
      </div>
      <AuthMediaColumn media={media} />
    </div>
  );
};
