/**
 * The pictures beside the forms of the new auth pages
 * (`components/site-v2/auth/*`). The forms' own texts are in `messages/`.
 */

import {
  type LandingVideo,
  landingV2Examples,
} from "@/lib/marketing/landing-v2-content";

export type AuthMedia = {
  /** What is in the picture. */
  caption: string;
  /** Which model made it. */
  credit: string;
  /** Decoration: the caption says what it shows. */
  imageSrc: string;
  /** Plays over the image while on screen. */
  video?: LandingVideo;
};

export const authMediaRegister: AuthMedia = {
  caption: "Белая лошадь скачет по кромке зимнего поля",
  credit: "Снято в Kling 4.5",
  imageSrc: landingV2Examples.window.video.poster,
  // No poster: the picture under the video is one, and it is not downloaded on
  // a phone, where the whole column is hidden.
  video: { ...landingV2Examples.window.video, poster: "" },
};

export const authMediaLogin: AuthMedia = {
  caption: "Деревянный домик на берегу горного озера на рассвете",
  credit: "Сделано в Nano Banana 3",
  imageSrc: landingV2Examples.window.image.src,
};

export const authMediaPassword: AuthMedia = {
  caption: "Оранжерея-кафе утром, мраморные столики и папоротники",
  credit: "Сделано в MAI-Image 2.7",
  imageSrc: "/images/model-landings/mai-image-2-7/greenhouse-cafe.webp",
};
