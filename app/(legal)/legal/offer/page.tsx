import type { Metadata } from "next";
import { getTranslations } from "@/lib/i18n/server-translate";
import { canonicalUrl } from "@/lib/seo/site";
import { isSubheading, OFFER_SECTIONS } from "./_lib/offer-sections";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.offer");
  return {
    // `pageTitle` already carries the brand, so opt out of the root
    // "%s | GIPITI" template instead of rendering "… - GIPITI | GIPITI".
    title: { absolute: t("pageTitle") },
    description: t("pageDescription"),
    alternates: { canonical: canonicalUrl("/legal/offer") },
  };
}

export default async function OfferPage() {
  const t = await getTranslations("legal.offer");

  return (
    <div className="flex min-h-dvh w-screen items-start justify-center bg-background py-12 md:py-16">
      <div className="w-full max-w-3xl px-4">
        <h1 className="mb-2 font-bold text-2xl md:text-3xl">{t("title")}</h1>
        <p className="mb-8 text-muted-foreground text-sm">
          {t("effectiveDate")}
        </p>

        <div className="space-y-8">
          {OFFER_SECTIONS.map(({ id, parts }) => (
            <section className="scroll-mt-6" id={id} key={id}>
              <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
                {t(`sections.${id}.title`)}
              </h2>
              <div className="space-y-3 text-muted-foreground text-sm leading-relaxed">
                {parts.map((part) =>
                  isSubheading(part) ? (
                    <h3 className="pt-2 font-medium text-foreground" key={part}>
                      {t(`sections.${id}.${part}`)}
                    </h3>
                  ) : (
                    <p key={part}>{t(`sections.${id}.${part}`)}</p>
                  )
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
