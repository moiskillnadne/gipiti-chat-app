import type { Metadata } from "next";
import { getTranslations } from "@/lib/i18n/server-translate";
import { buildLegalMetadata } from "../_lib/legal-metadata";
import {
  REQUISITES_SECTIONS,
  requisitesLinkProps,
} from "./_lib/requisites-sections";

export const generateMetadata = (): Promise<Metadata> =>
  buildLegalMetadata("requisites");

export default async function RequisitesPage() {
  const t = await getTranslations("legal.requisites");

  return (
    <div className="flex min-h-dvh w-screen items-start justify-center bg-background py-12 md:py-16">
      <div className="w-full max-w-2xl px-4">
        <h1 className="mb-8 font-bold text-2xl md:text-3xl">{t("title")}</h1>

        <div className="space-y-8">
          {REQUISITES_SECTIONS.map(({ id, rows }) => (
            <section key={id}>
              <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
                {t(`sections.${id}`)}
              </h2>
              <dl className="space-y-3">
                {rows.map(({ field, link }) => (
                  <div
                    className="grid gap-1 sm:grid-cols-3 sm:gap-4"
                    key={field}
                  >
                    <dt className="font-medium text-muted-foreground text-sm">
                      {t(`fields.${field}`)}
                    </dt>
                    <dd className="text-sm sm:col-span-2">
                      {link ? (
                        <a
                          className="text-blue-600 hover:underline"
                          href={
                            requisitesLinkProps(link, t(`values.${field}`)).href
                          }
                          rel={
                            requisitesLinkProps(link, t(`values.${field}`)).rel
                          }
                          target={
                            requisitesLinkProps(link, t(`values.${field}`))
                              .target
                          }
                        >
                          {t(`values.${field}`)}
                        </a>
                      ) : (
                        t(`values.${field}`)
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
