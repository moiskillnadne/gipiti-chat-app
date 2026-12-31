/**
 * Landing for the Meta video model: Muse Video 2.0.
 *
 * Facts the copy follows: 720p clips with sound, 5 or 10 s, from text or one
 * image.
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import { buildChips, buildVideoSteps, sharedMediaFaq } from "./media-shared";
import {
  KLING_45_SLUG,
  MUSE_IMAGE_20_SLUG,
  MUSE_VIDEO_20_SLUG,
  SEEDANCE_26_FLASH_SLUG,
  VEO_SLUG,
  vpnBenefit,
} from "./shared";
import type { ModelLanding } from "./types";

export const metaVideoLandings: ModelLanding[] = [
  {
    kind: "video",
    slug: MUSE_VIDEO_20_SLUG,
    updatedAt: "2026-12-25",
    modelId: "muse-video-2.0",
    name: "Meta Muse Video 2.0",
    vendor: "Meta",
    accent: "blue",
    badge: "Meta · Новинка · Видео",
    h1Top: "Meta Muse Video 2.0 —",
    h1Gradient: "ролики со звуком от Meta",
    sub: `Видеомодель Meta уже в GIPITI — ролики 720p со звуком по описанию или из вашей картинки, на 5 или 10 секунд. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Meta Muse Video 2.0",
    metaTitle: "Meta Muse Video 2.0 — нейросеть для видео со звуком | GIPITI",
    metaDescription:
      "Meta Muse Video 2.0 в GIPITI — ролики 720p со звуком на 5 или 10 секунд по тексту или из картинки. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Вечерний город после дождя: красный трамвай проезжает мимо кафе, неоновые вывески отражаются в мокрой брусчатке, звон трамвая и шум улицы",
      aiIntro: "Готово — **вечерний трамвай** и шум улицы:",
      aspect: "16:9",
      resultCaption: "Трамвай мимо кафе · неон после дождя",
      resultMeta: "5 секунд · 1280 × 720 · 16:9 · со звуком",
      sample: {
        src: "/images/model-landings/meta-muse-video-2-0/tram-rainy-evening.webp",
        alt: "Кадр из ролика: красный трамвай с включённой фарой подъезжает к кафе с неоновой вывеской, огни отражаются в мокрой брусчатке",
        width: 1280,
        height: 720,
        video: {
          src: "/videos/model-landings/meta-muse-video-2-0/tram-rainy-evening.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "volume",
        title: "Звук создаётся вместе с видео",
        text: "Шаги, крики чаек, шум улицы и ветер появляются в том же запуске, что и картинка.",
      },
      {
        icon: "ratio",
        title: "5 или 10 секунд в 720p",
        text: "Горизонтальный кадр для сайта и презентаций или вертикальный для ленты и сторис.",
      },
      {
        icon: "image",
        title: "По тексту или из картинки",
        text: "Опишите сцену словами или прикрепите одно изображение в JPEG, PNG или WebP, и модель добавит ему движение.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Meta Muse Video 2.0",
      "Кто в кадре, что происходит и что слышно — или прикрепите одну картинку, которую нужно оживить."
    ),
    audience: [
      {
        title: "Спорт и блоги о здоровье",
        text: "Вертикальные сюжеты с человеком в движении на 10 секунд.",
        userMessage:
          "Рассвет на набережной: женщина в спортивной куртке завязывает шнурки, поднимается и убегает вдоль реки, слышны шаги и чайки, 9:16",
        aiReply: "**Ролик 9:16** · пробежка на рассвете",
        sample: {
          src: "/images/model-landings/meta-muse-video-2-0/runner-embankment.webp",
          alt: "Кадр из вертикального ролика: бегунья присела на набережной и завязывает шнурок на розовой кроссовке, за ней река в рассветных красках",
          width: 720,
          height: 1280,
          video: {
            src: "/videos/model-landings/meta-muse-video-2-0/runner-embankment.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Тревел и природа",
        text: "Пролёты над пейзажем для заставок и вступлений.",
        userMessage:
          "Полёт над заснеженным сосновым лесом и извилистой незамёрзшей рекой, утреннее солнце, лёгкая дымка, свист ветра",
        aiReply: "**Ролик** · полёт над зимним лесом",
        sample: {
          src: "/images/model-landings/meta-muse-video-2-0/winter-river-flight.webp",
          alt: "Кадр из ролика: вид сверху на заснеженный сосновый лес в утренней дымке, за деревьями проглядывает река",
          width: 1280,
          height: 720,
          video: {
            src: "/videos/model-landings/meta-muse-video-2-0/winter-river-flight.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Афиши и анонсы",
        text: "Готовая афиша оживает — в ленте такую заметят скорее.",
        userMessage:
          "Оживи афишу: мерцают гирлянды, дрожит луч проектора 📎 poster.png",
        aiReply: "**Афиша ожила, 3:4** · гирлянды, луч проектора, наезд камеры",
        sample: {
          src: "/images/model-landings/meta-muse-video-2-0/poster-alive.webp",
          alt: "Кадр из ролика: ретро-афиша «КИНО ПОД ЗВЁЗДАМИ», над двором горят гирлянды, зрители смотрят фильм на экране в луче проектора",
          width: 720,
          height: 960,
          video: {
            src: "/videos/model-landings/meta-muse-video-2-0/poster-alive.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Meta Muse Video 2.0?",
        answer:
          "Видеомодель компании Meta: создаёт ролики со звуком по текстовому описанию или из загруженной картинки. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Какое качество и длительность у роликов?",
        answer:
          "Только 720p, длительность — 5 или 10 секунд. Ролик 16:9 получается 1280 × 720, 9:16 — 720 × 1280. Обычно ролик готов меньше чем за минуту.",
      },
      {
        question: "Какие звуки будут в ролике?",
        answer:
          "Звуки сцены и атмосфера: шум улицы, шаги, ветер, птицы. Опишите в запросе, что должно быть слышно. Примеры на странице воспроизводятся без звука, в чате ролик приходит со звуком.",
      },
      {
        question: "Как оживить готовую картинку?",
        answer:
          "Прикрепите одно изображение в JPEG, PNG или WebP и напишите, что в нём должно двигаться. Формат выберите в настройках под картинку: для вертикальной афиши — 3:4 или 9:16. Если оставить 16:9, модель перекомпонует кадр и часть изображения может пропасть.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      {
        name: "Meta Muse Image 2.0",
        tag: "Изображения",
        slug: MUSE_IMAGE_20_SLUG,
      },
      {
        name: "Seedance 2.6 Flash",
        tag: "Видео",
        slug: SEEDANCE_26_FLASH_SLUG,
      },
      { name: "Kling 4.5", tag: "Видео", slug: KLING_45_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
    ]),
  },
];
