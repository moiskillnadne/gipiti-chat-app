import {
  Copy,
  Ellipsis,
  Mic,
  PanelLeft,
  Plus,
  RefreshCw,
  Sparkles,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import Image from "next/image";
import type { ReactElement } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import styles from "./phone.module.css";

/** A drawing of the app's chat, hidden from screen readers. */
export const PhonePreview = (): ReactElement => {
  const t = useTranslations("appPage.phone");

  return (
    <div aria-hidden="true" className={styles.frame}>
      <div className={styles.glass}>
        <div className={styles.screen}>
          <div className={styles.top}>
            <span className={styles.round}>
              <PanelLeft size={18} />
            </span>
            <span className={styles.round}>
              <SquarePen size={18} strokeWidth={1.8} />
            </span>
          </div>
          <div className={styles.thread}>
            <Image
              alt=""
              className={styles.photo}
              height={168}
              src="/images/app/phone-photo.webp"
              unoptimized
              width={168}
            />
            <div className={styles.question}>{t("question")}</div>
            <div className={styles.answer}>
              <span className={styles.avatar}>
                <Sparkles size={14} />
              </span>
              <div className={styles.body}>
                <p>
                  {t("answerLead")} <b>{t("answerName")}</b>
                  {t("answerRest")}
                </p>
                <ol>
                  <li>{t("tipCut")}</li>
                  <li>{t("tipWater")}</li>
                  <li>{t("tipChange")}</li>
                </ol>
                <p>{t("answerEnd")}</p>
                <div className={styles.actions}>
                  <Copy size={16} />
                  <ThumbsUp size={16} />
                  <ThumbsDown size={16} />
                  <RefreshCw size={16} />
                  <Ellipsis size={16} />
                </div>
              </div>
            </div>
          </div>
          <div className={styles.composer}>
            <span className={styles.round}>
              <Plus size={20} strokeWidth={1.8} />
            </span>
            <span>{t("placeholder")}</span>
            <span className={`${styles.round} ${styles.send}`}>
              <Mic size={19} strokeWidth={1.7} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
