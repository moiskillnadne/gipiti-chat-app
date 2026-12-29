import type { Metadata } from "next";
import type { ReactElement } from "react";
import { getTranslations, type TranslateFn } from "@/lib/i18n/server-translate";
import { buildLegalMetadata } from "../_lib/legal-metadata";
import { PRIVACY_SECTIONS, type PrivacyBlock } from "./_lib/privacy-sections";

export const generateMetadata = (): Promise<Metadata> =>
  buildLegalMetadata("privacy");

const renderBlock = (
  t: TranslateFn,
  id: string,
  block: PrivacyBlock
): ReactElement => {
  const text = (key: string): string => t(`sections.${id}.${key}`);

  switch (block.type) {
    case "paragraph":
      return <p key={block.key}>{text(block.key)}</p>;
    case "subheading":
      return (
        <h3 className="font-medium text-foreground" key={block.key}>
          {text(block.key)}
        </h3>
      );
    case "list":
      return (
        <ul className="list-disc space-y-1 pl-5" key={block.keys.join()}>
          {block.keys.map((key) => (
            <li key={key}>{text(key)}</li>
          ))}
        </ul>
      );
    default:
      return (
        <dl className="space-y-2 text-sm" key="rows">
          {block.rows.map(({ label, value, isEmail }) => (
            <div className="grid gap-1 sm:grid-cols-3 sm:gap-4" key={label}>
              <dt className="font-medium text-muted-foreground">
                {text(label)}
              </dt>
              <dd className="sm:col-span-2">
                {isEmail ? (
                  <a
                    className="text-blue-600 hover:underline"
                    href={`mailto:${text(value)}`}
                  >
                    {text(value)}
                  </a>
                ) : (
                  text(value)
                )}
              </dd>
            </div>
          ))}
        </dl>
      );
  }
};

export default async function PrivacyPage() {
  const t = await getTranslations("legal.privacy");

  return (
    <div className="flex min-h-dvh w-screen items-start justify-center bg-background py-12 md:py-16">
      <div className="w-full max-w-3xl px-4">
        <h1 className="mb-2 font-bold text-2xl md:text-3xl">{t("title")}</h1>
        <p className="mb-8 text-muted-foreground text-sm">
          {t("effectiveDate")}
        </p>

        <div className="space-y-8">
          {PRIVACY_SECTIONS.map(({ id, blocks }) => {
            const content = blocks.map((block) => renderBlock(t, id, block));

            return (
              <section key={id}>
                <h2 className="mb-4 border-border border-b pb-2 font-semibold text-lg">
                  {t(`sections.${id}.title`)}
                </h2>
                {blocks[0]?.type === "rows" ? (
                  content
                ) : (
                  <div className="space-y-3 text-muted-foreground text-sm leading-relaxed">
                    {content}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
