import Image from "next/image";
import type { ReactElement } from "react";
import shared from "@/components/site-v2/shared.module.css";
import { landingV2More } from "@/lib/marketing/landing-v2-content";
import styles from "./more.module.css";
import { VoiceBars } from "./voice-bars";

const PHOTO_SIZES = "(max-width: 760px) calc(100vw - 64px), 520px";

const Chips = ({ items }: { items: string[] }): ReactElement => (
  <ul className={styles.chips}>
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

const Title = ({
  title,
  text,
}: {
  title: string;
  text: string;
}): ReactElement => (
  <div>
    <h3>{title}</h3>
    <p>{text}</p>
  </div>
);

export const MoreSection = (): ReactElement => {
  const { photo, files, voice, documents, memory, code } = landingV2More;

  return (
    <section
      className={`${shared.wrap} ${shared.section}`}
      data-section="more"
      id="can"
    >
      <h2 className={shared.heading}>{landingV2More.title}</h2>
      <div className={styles.grid}>
        <article className={styles.wide}>
          <Title text={photo.text} title={photo.title} />
          <div className={styles.photo}>
            <Image
              alt={photo.before.alt}
              fill
              sizes={PHOTO_SIZES}
              src={photo.before.src}
            />
            <Image
              alt={photo.after.alt}
              className={styles.after}
              fill
              sizes={PHOTO_SIZES}
              src={photo.after.src}
            />
            <i aria-hidden="true" className={styles.edge} />
          </div>
        </article>
        <article className={styles.outlined}>
          <Title text={files.text} title={files.title} />
          <Chips items={files.items} />
        </article>
        <article>
          <Title text={voice.text} title={voice.title} />
          <VoiceBars />
        </article>
        <article>
          <Title text={documents.text} title={documents.title} />
          <Chips items={documents.items} />
        </article>
        <article className={styles.outlined}>
          <Title text={memory.text} title={memory.title} />
          <Chips items={memory.items} />
        </article>
        <article className={styles.wide}>
          <Title text={code.text} title={code.title} />
          <pre className={styles.code}>
            <u>{code.comment}</u>
            {`\n${code.body}`}
          </pre>
        </article>
      </div>
    </section>
  );
};
