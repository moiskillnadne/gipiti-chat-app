import type { Metadata } from "next";
import { getTranslations } from "@/lib/i18n/server-translate";
import { canonicalUrl } from "@/lib/seo/site";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.requisites");
  return {
    // `pageTitle` already carries the brand, so opt out of the root
    // "%s | GIPITI" template instead of rendering "… - GIPITI | GIPITI".
    title: { absolute: t("pageTitle") },
    description: t("pageDescription"),
    alternates: { canonical: canonicalUrl("/legal/requisites") },
  };
}

export default async function RequisitesPage() {
  const t = await getTranslations("legal.requisites");

  return (
    <div className="flex min-h-dvh w-screen items-start justify-center bg-background py-12 md:py-16">
      <div className="w-full max-w-2xl px-4">
        <h1 className="mb-8 font-bold text-2xl md:text-3xl">{t("title")}</h1>

        <div className="space-y-8">
          {/* Business Info */}
          <section>
            <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
              {t("sections.businessInfo")}
            </h2>
            <dl className="space-y-3">
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.entrepreneur")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.entrepreneur")}
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.inn")}
                </dt>
                <dd className="text-sm sm:col-span-2">{t("values.inn")}</dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.ogrnip")}
                </dt>
                <dd className="text-sm sm:col-span-2">{t("values.ogrnip")}</dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.registrationDate")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.registrationDate")}
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.registrar")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.registrar")}
                </dd>
              </div>
            </dl>
          </section>

          {/* Address */}
          <section>
            <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
              {t("sections.address")}
            </h2>
            <dl className="space-y-3">
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.legalAddress")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.legalAddress")}
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.postalAddress")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.postalAddress")}
                </dd>
              </div>
            </dl>
          </section>

          {/* Bank Details */}
          <section>
            <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
              {t("sections.bankDetails")}
            </h2>
            <dl className="space-y-3">
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.bank")}
                </dt>
                <dd className="text-sm sm:col-span-2">{t("values.bank")}</dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.bik")}
                </dt>
                <dd className="text-sm sm:col-span-2">{t("values.bik")}</dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.accountNumber")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.accountNumber")}
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.correspondentAccount")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  {t("values.correspondentAccount")}
                </dd>
              </div>
            </dl>
          </section>

          {/* Contact Info */}
          <section>
            <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
              {t("sections.contactInfo")}
            </h2>
            <dl className="space-y-3">
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.email")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  <a
                    className="text-blue-600 hover:underline"
                    href={`mailto:${t("values.email")}`}
                  >
                    {t("values.email")}
                  </a>
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.phone")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  <a
                    className="text-blue-600 hover:underline"
                    href={`tel:${t("values.phone")}`}
                  >
                    {t("values.phone")}
                  </a>
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-3 sm:gap-4">
                <dt className="font-medium text-muted-foreground text-sm">
                  {t("fields.website")}
                </dt>
                <dd className="text-sm sm:col-span-2">
                  <a
                    className="text-blue-600 hover:underline"
                    href={t("values.website")}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {t("values.website")}
                  </a>
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
