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
  title: string;
  lead: string;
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
          <h1>{title}</h1>
          <p className={styles.lead}>{lead}</p>
          <div className={styles.form}>{children}</div>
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
