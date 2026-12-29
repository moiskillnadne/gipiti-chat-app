import Image from "next/image";
import Link from "next/link";
import type { ReactElement } from "react";

import { providerLogos } from "@/components/icons/logos";
import shared from "@/components/site-v2/shared.module.css";
import {
  type LandingModel,
  landingV2Models,
} from "@/lib/marketing/landing-v2-content";
import { getModelLandingByModelId } from "@/lib/marketing/model-landings";
import styles from "./sections.module.css";

const getModelHref = (modelId: string): string => {
  const landing = getModelLandingByModelId(modelId);
  return landing ? `/models/${landing.slug}` : "/models";
};

const ModelRow = ({ model }: { model: LandingModel }): ReactElement => {
  const Logo = model.provider ? providerLogos[model.provider] : null;

  return (
    <Link
      className={styles.model}
      href={getModelHref(model.modelId)}
      prefetch={false}
    >
      {model.image ? (
        <Image alt="" height={52} sizes="52px" src={model.image} width={52} />
      ) : (
        <i aria-hidden="true">{Logo && <Logo size={22} />}</i>
      )}
      <span>
        <b>{model.name}</b>
        <small>{model.note}</small>
      </span>
    </Link>
  );
};

export const ModelsSection = (): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="models"
    id="models"
  >
    <h2 className={shared.heading}>{landingV2Models.title}</h2>
    <p className={shared.lead}>
      {landingV2Models.lead}
      <Link
        className={`${shared.textLink} ${shared.inlineLink}`}
        href="/models"
        prefetch={false}
      >
        {landingV2Models.catalog}
      </Link>
    </p>
    <div className={styles.models}>
      {landingV2Models.columns.map((column) => (
        <div key={column.title}>
          <h3>{column.title}</h3>
          {column.models.map((model) => (
            <ModelRow key={model.modelId} model={model} />
          ))}
        </div>
      ))}
    </div>
  </section>
);
