import Image from "next/image";
import type { ReactElement } from "react";

import { VisibleVideo } from "@/components/landing-v2/visible-video";
import type { AuthMedia } from "@/lib/marketing/site-v2-auth-content";

import styles from "./auth.module.css";

/** The picture or clip beside a form. Hidden, and not loaded, on phones. */
export const AuthMediaColumn = ({
  media,
}: {
  media: AuthMedia;
}): ReactElement => (
  <aside className={styles.media}>
    <Image
      alt=""
      fill
      sizes="(max-width: 900px) 1px, 50vw"
      src={media.imageSrc}
    />
    {media.video ? <VisibleVideo video={media.video} /> : null}
    <p className={styles.caption}>
      {media.caption}
      <span>{media.credit}</span>
    </p>
  </aside>
);
