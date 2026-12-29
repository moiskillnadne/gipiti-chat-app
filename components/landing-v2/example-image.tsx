import { getImageProps } from "next/image";
import type { ReactElement } from "react";

import type { LandingCroppedImage } from "@/lib/marketing/landing-v2-content";

const SIZES = "(max-width: 900px) calc(100vw - 64px), 800px";

/**
 * Up to this width the window shows no more than the middle 4:3 of the picture.
 * A crop of it gives the same view at about 60% of the bytes.
 */
const PHONE_MEDIA = "(max-width: 440px)";
const WIDER_MEDIA = "(min-width: 440.02px)";

/**
 * The picture of the app window, the page's largest paint. React preloads no
 * image inside `picture`, so both variants are preloaded here.
 */
export const ExampleImage = ({
  alt,
  src,
  phoneSrc,
}: LandingCroppedImage): ReactElement => {
  const { props } = getImageProps({
    alt,
    fetchPriority: "high",
    fill: true,
    loading: "eager",
    sizes: SIZES,
    src,
  });

  return (
    <>
      <link
        as="image"
        fetchPriority="high"
        href={phoneSrc}
        media={PHONE_MEDIA}
        rel="preload"
        type="image/avif"
      />
      <link
        as="image"
        fetchPriority="high"
        imageSizes={SIZES}
        imageSrcSet={props.srcSet}
        media={WIDER_MEDIA}
        rel="preload"
      />
      <picture>
        <source media={PHONE_MEDIA} srcSet={phoneSrc} type="image/avif" />
        {/* biome-ignore lint/nursery/useImageSize: `fill` sizes the image through CSS */}
        <img {...props} alt={alt} />
      </picture>
    </>
  );
};
