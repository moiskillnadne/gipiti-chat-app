import type { ReactElement } from "react";

import {
  PRIVACY_SECTIONS,
  type PrivacyBlock,
} from "@/app/(legal)/legal/privacy/_lib/privacy-sections";
import { getTranslations } from "@/lib/i18n/server-translate";

import shared from "../shared.module.css";
import { DocumentView } from "./document-view";
import styles from "./legal.module.css";
import { LegalShell } from "./legal-shell";

type BlockProps = {
  block: PrivacyBlock;
  text: (key: string) => string;
};

const Block = ({ block, text }: BlockProps): ReactElement => {
  switch (block.type) {
    case "paragraph":
      return <p>{text(block.key)}</p>;
    case "subheading":
      return <h3>{text(block.key)}</h3>;
    case "list":
      return (
        <ul>
          {block.keys.map((key) => (
            <li key={key}>{text(key)}</li>
          ))}
        </ul>
      );
    default:
      return (
        <dl className={styles.rows}>
          {block.rows.map(({ label, value, isEmail }) => (
            <div key={label}>
              <dt>{text(label)}</dt>
              <dd>
                {isEmail ? (
                  <a className={shared.textLink} href={`mailto:${text(value)}`}>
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

const toBlockKey = (block: PrivacyBlock): string => {
  if (block.type === "list") {
    return block.keys.join();
  }
  return block.type === "rows" ? block.type : block.key;
};

export const PrivacyDocument = async (): Promise<ReactElement> => {
  const t = await getTranslations("legal.privacy");
  const sections = PRIVACY_SECTIONS.map(({ id, blocks }) => ({
    id,
    title: t(`sections.${id}.title`),
    content: blocks.map((block) => (
      <Block
        block={block}
        key={toBlockKey(block)}
        text={(key) => t(`sections.${id}.${key}`)}
      />
    )),
  }));

  return (
    <LegalShell
      lead={t("effectiveDate")}
      path="/legal/privacy"
      title={t("title")}
    >
      <DocumentView sections={sections} />
    </LegalShell>
  );
};
