import {
  Camera,
  Folder,
  Image,
  MessageSquareText,
  Mic,
  RefreshCw,
} from "lucide-react";
import type { ReactElement } from "react";

import shared from "@/components/site-v2/shared.module.css";
import { useTranslations } from "@/lib/i18n/translate";

import styles from "./app-page.module.css";
import { PhonePreview } from "./phone-preview";

const FEATURES = [
  { id: "chat", Icon: MessageSquareText },
  { id: "photo", Icon: Camera },
  { id: "voice", Icon: Mic },
  { id: "image", Icon: Image },
  { id: "projects", Icon: Folder },
  { id: "sync", Icon: RefreshCw },
] as const;

export const PhoneFeatures = (): ReactElement => {
  const t = useTranslations("appPage");

  return (
    <section className={`${shared.wrap} ${shared.section}`}>
      <h2 className={shared.heading}>{t("featuresTitle")}</h2>
      <div className={styles.features}>
        <PhonePreview />
        <ul className={styles.featureList}>
          {FEATURES.map(({ id, Icon }) => (
            <li key={id}>
              <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
              <div>
                <h3>{t(`features.${id}Title`)}</h3>
                <p>{t(`features.${id}Text`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};
