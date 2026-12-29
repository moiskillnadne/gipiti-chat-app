import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import { providerLogos } from "@/components/icons/logos";
import { getModelLandingByModelId } from "@/lib/marketing/model-landings";
import type { CatalogModel } from "@/lib/marketing/models-catalog";

import styles from "./catalog.module.css";
import { CollapsibleList } from "./collapsible-list";
import { toCoverWidth } from "./cover-sizes";
import { findSampleByModelId } from "./landing-sample";
import { MediaView } from "./media-view";
import { toSearchText } from "./search-models";

/** The square picture of a card, desktop in px and on a phone in vw. */
const toCardSizes = (sample: { width: number; height: number }): string =>
  `(min-width: 1001px) ${toCoverWidth({ width: 270, height: 270 }, sample)}px, ${toCoverWidth({ width: 45, height: 45 }, sample)}vw`;

/** A link to the model's landing; a model without one is plain text. */
const ModelItem = ({
  model,
  className,
  children,
}: {
  model: CatalogModel;
  className: string;
  children: ReactNode;
}): ReactElement => {
  const landing = getModelLandingByModelId(model.modelId);

  return (
    <li data-search={toSearchText(model)}>
      {landing ? (
        <Link
          className={className}
          href={`/models/${landing.slug}`}
          prefetch={false}
        >
          {children}
        </Link>
      ) : (
        <div className={className}>{children}</div>
      )}
    </li>
  );
};

const ModelText = ({ model }: { model: CatalogModel }): ReactElement => (
  <span className={styles.text}>
    <h3>{model.name}</h3>
    <span className={styles.meta}>
      {model.vendor}
      {model.tag ? <em>{model.tag}</em> : null}
    </span>
    <p>{model.description}</p>
  </span>
);

const ModelRow = ({ model }: { model: CatalogModel }): ReactElement => {
  const Logo = providerLogos[model.provider];

  return (
    <ModelItem className={styles.row} model={model}>
      <span aria-hidden="true" className={styles.logo}>
        <Logo size={22} />
      </span>
      <ModelText model={model} />
    </ModelItem>
  );
};

export const ModelRows = ({
  models,
  initial,
}: {
  models: readonly CatalogModel[];
  initial: 4 | 8 | 12;
}): ReactElement => (
  <CollapsibleList
    className={styles.rows}
    count={models.length}
    initial={initial}
  >
    {models.map((model) => (
      <ModelRow key={model.modelId} model={model} />
    ))}
  </CollapsibleList>
);

/** Models with a render of their own as pictures, the others as rows. */
export const ModelCards = ({
  models,
}: {
  models: readonly CatalogModel[];
}): ReactElement => {
  const withSample = models.flatMap((model) => {
    const sample = findSampleByModelId(model.modelId);

    return sample ? [{ model, sample }] : [];
  });
  const withoutSample = models.filter(
    (model) => !findSampleByModelId(model.modelId)
  );

  return (
    <>
      <CollapsibleList
        className={styles.cards}
        count={withSample.length}
        initial={8}
      >
        {withSample.map(({ model, sample }) => (
          <ModelItem className={styles.card} key={model.modelId} model={model}>
            <span className={styles.picture}>
              <MediaView
                isPlayedOnHover
                sample={sample}
                sizes={toCardSizes(sample)}
              />
            </span>
            <ModelText model={model} />
          </ModelItem>
        ))}
      </CollapsibleList>
      {withoutSample.length > 0 ? (
        <ModelRows initial={4} models={withoutSample} />
      ) : null}
    </>
  );
};
