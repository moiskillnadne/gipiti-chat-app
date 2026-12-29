import Link from "next/link";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import shared from "@/components/site-v2/shared.module.css";
import { landingPricingLink } from "@/lib/marketing/landing-nav-links";
import type { ModelLanding } from "@/lib/marketing/model-landings/types";
import { modelLandingContent } from "@/lib/marketing/models-page-content";

import { ChatAnswer } from "./chat-answer";
import styles from "./hero.module.css";
import { HeroMedia } from "./hero-media";

export const LandingHero = ({
  landing,
}: {
  landing: ModelLanding;
}): ReactElement => {
  const userMessage =
    landing.kind === "text"
      ? landing.heroChat.userMessage
      : landing.heroMedia.userMessage;

  return (
    <section className={`${shared.wrap} ${styles.hero}`} data-section="hero">
      <div>
        <p className={styles.badge}>{landing.badge}</p>
        <h1>
          <span>{landing.h1Top}</span>
          <br />
          <span>{landing.h1Gradient}</span>
        </h1>
        <p className={styles.sub}>{landing.sub}</p>
        <div className={styles.prompt}>
          <p>{userMessage}</p>
          <TrackedLink
            className={`${shared.button} ${shared.accent} ${styles.action}`}
            href="/register"
            placement="model_landing_hero"
            prefetch={false}
          >
            {landing.ctaMain}
          </TrackedLink>
        </div>
        <Link
          className={shared.textLink}
          href={landingPricingLink.href}
          prefetch={false}
        >
          {landingPricingLink.label}
        </Link>
        <p className={styles.proof}>{modelLandingContent.proof}</p>
      </div>
      {landing.kind === "text" ? (
        <ChatAnswer landing={landing} />
      ) : (
        <HeroMedia landing={landing} />
      )}
    </section>
  );
};
