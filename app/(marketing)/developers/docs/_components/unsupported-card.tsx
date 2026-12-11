import docsStyles from "@/app/api-keys/docs/_components/docs.module.css";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import { developersUnsupportedSection } from "@/lib/marketing/developers-content";

/** What the API does not do, in the look of the other docs cards. */
export async function UnsupportedCard() {
  const t = await getTranslations("developers.docs");

  return (
    <section aria-labelledby="docs-unsupported-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-unsupported-title">
          {developersUnsupportedSection.title}
        </h2>
        <span className={dash.cardMeta}>{t("unsupportedMeta")}</span>
      </div>
      <ul className={docsStyles.list}>
        {developersUnsupportedSection.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
