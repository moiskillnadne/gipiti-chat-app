import Image from "next/image";
import type { ReactElement } from "react";

import {
  landingV2Examples,
  landingV2TasksSection,
} from "@/lib/marketing/landing-v2-content";

import { TaskFooter } from "./task-footer";
import styles from "./tasks.module.css";
import { VisibleVideo } from "./visible-video";

export const PictureTask = (): ReactElement => {
  const { picture } = landingV2TasksSection;
  const image = landingV2Examples.tasks.picture;

  return (
    <div className={styles.card}>
      <div className={styles.frame}>
        <Image
          alt={image.alt}
          className={styles.cover}
          fill
          sizes="(max-width: 760px) calc(100vw - 72px), 480px"
          src={image.src}
        />
      </div>
      <h3>{picture.title}</h3>
      <p className={styles.description}>{picture.text}</p>
      <TaskFooter example={picture.repeat} />
    </div>
  );
};

export const ClipTask = (): ReactElement => {
  const { clip } = landingV2TasksSection;
  const video = landingV2Examples.tasks.clip;

  return (
    <div className={styles.card}>
      <div className={styles.frame}>
        <VisibleVideo className={styles.cover} video={video} />
        <div className={styles.inset}>
          <Image
            alt={video.photoAlt}
            height={104}
            sizes="128px"
            src={video.poster}
            width={116}
          />
          {video.photoCaption}
        </div>
      </div>
      <h3>{clip.title}</h3>
      <p className={styles.description}>{clip.text}</p>
      <TaskFooter example={clip.repeat} />
    </div>
  );
};
