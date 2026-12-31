import type { Metadata } from "next";
import Link from "next/link";
import type { ReactElement } from "react";

import { getTranslations, type TranslateFn } from "@/lib/i18n/server-translate";
import { canonicalUrl } from "@/lib/seo/site";

import {
  ACCOUNT_DELETION_SECTIONS,
  type AccountDeletionSection,
} from "./_lib/account-deletion-sections";

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations("accountDeletion");

  return {
    title: { absolute: t("pageTitle") },
    description: t("pageDescription"),
    alternates: { canonical: canonicalUrl("/account-deletion") },
  };
};

const renderSection = (
  t: TranslateFn,
  { id, list, keys }: AccountDeletionSection
): ReactElement => {
  const items = keys.map((key) => {
    const text = t(`sections.${id}.${key}`);

    return list === "paragraphs" ? (
      <p key={key}>{text}</p>
    ) : (
      <li key={key}>{text}</li>
    );
  });

  return (
    <section key={id}>
      <h2 className="mb-3 font-semibold text-lg text-white">
        {t(`sections.${id}.title`)}
      </h2>
      <div className="space-y-3">
        {list === "steps" && (
          <ol className="list-decimal space-y-2 pl-5">{items}</ol>
        )}
        {list === "items" && (
          <ul className="list-disc space-y-2 pl-5">{items}</ul>
        )}
        {list === "paragraphs" && items}
      </div>
    </section>
  );
};

/** Public: the app stores ask for an address that explains account deletion. */
export default async function AccountDeletionPage(): Promise<ReactElement> {
  const t = await getTranslations("accountDeletion");
  const email = t("supportEmail");
  const linkClassName = "text-white underline underline-offset-4";

  return (
    <div className="min-h-dvh bg-zinc-950 px-4 py-12 text-zinc-300 md:py-16">
      <main className="mx-auto max-w-2xl break-words leading-relaxed">
        <Link className={linkClassName} href="/">
          {t("home")}
        </Link>
        <h1 className="mt-6 mb-4 font-bold text-2xl text-white md:text-3xl">
          {t("title")}
        </h1>
        <p className="mb-8">{t("intro")}</p>

        <div className="space-y-8">
          {ACCOUNT_DELETION_SECTIONS.map((section) =>
            renderSection(t, section)
          )}
        </div>

        <footer className="mt-10 space-y-2 border-zinc-800 border-t pt-6">
          <p>
            {t("supportTitle")}:{" "}
            <a className={linkClassName} href={`mailto:${email}`}>
              {email}
            </a>
          </p>
          <p>
            <Link className={linkClassName} href="/legal/privacy">
              {t("privacyLink")}
            </Link>
          </p>
          <p>
            <Link className={linkClassName} href="/legal/offer">
              {t("offerLink")}
            </Link>
          </p>
        </footer>
      </main>
    </div>
  );
}
