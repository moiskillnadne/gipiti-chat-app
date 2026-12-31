/**
 * Landing for the Black Forest Labs video model: Flux 3 Video.
 *
 * Registry facts the copy follows: 5- or 10-second clips, six aspect ratios
 * and an optional image input (text-to-video or image-to-video).
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import { buildChips, buildVideoSteps, sharedMediaFaq } from "./media-shared";
import {
  FLUX_31_IMAGE_SLUG,
  FLUX_31_VIDEO_SLUG,
  FLUX_VIDEO_SLUG,
  KLING_30_SLUG,
  SEEDANCE_26_SLUG,
  VEO_SLUG,
  vpnBenefit,
} from "./shared";
import type { ModelLanding } from "./types";

export const bflVideoLandings: ModelLanding[] = [
  {
    kind: "video",
    slug: FLUX_31_VIDEO_SLUG,
    updatedAt: "2026-12-31",
    modelId: "flux-3.1-video",
    name: "Flux 3.1 Video",
    vendor: "Black Forest Labs",
    accent: "teal",
    badge: "Black Forest Labs · Новинка · Видео",
    h1Top: "Flux 3.1 Video —",
    h1Gradient: "ролики со звуком от Black Forest Labs",
    sub: `Обновлённая видеомодель авторов Flux уже в GIPITI — ролики на 5 или 10 секунд со звуком по описанию или из готового изображения. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Flux 3.1 Video",
    metaTitle: "Flux 3.1 Video — нейросеть для видео со звуком | GIPITI",
    metaDescription:
      "Flux 3.1 Video в GIPITI — генерация видео со звуком по тексту или из изображения: 5 или 10 секунд, форматы 16:9 и 9:16. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Ролик на 5 секунд: паровоз идёт по каменному виадуку над туманной долиной на рассвете, шум поезда и ветра, 16:9",
      aiIntro: "Готово — **5 секунд** со звуком поезда:",
      aspect: "16:9",
      resultCaption: "Паровоз на виадуке · рассвет над туманной долиной",
      resultMeta: "5 секунд · 16:9 · 1280 × 704 · со звуком",
      sample: {
        src: "/images/model-landings/flux-3-1-video/viaduct-train-sunrise.webp",
        alt: "Кадр из ролика: паровоз с красными вагонами и длинным шлейфом пара идёт по каменному виадуку над туманной горной долиной на рассвете",
        width: 1280,
        height: 704,
        video: {
          src: "/videos/model-landings/flux-3-1-video/viaduct-train-sunrise.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "sparkles",
        title: "Фирменная картинка Flux",
        text: "Модель Black Forest Labs, авторов серии Flux: узнаваемая работа со светом, туманом и фактурой, на которых держатся атмосферные кадры.",
      },
      {
        icon: "volume",
        title: "Звук создаётся вместе с видео",
        text: "Шум поезда, плеск волн, звон посуды — звуковая дорожка рождается в том же проходе, что и картинка, отдельно озвучивать ролик не нужно.",
      },
      {
        icon: "ratio",
        title: "По тексту или из картинки, 5 или 10 секунд",
        text: "Опишите сцену словами или прикрепите изображение, чтобы модель его оживила. Длительность выбирается в чате; формат 16:9 или 9:16 — для ролика по тексту, а из картинки ролик повторяет её пропорции. Размер кадра по тексту — 1280 × 704.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Flux 3.1 Video",
      "Что происходит в кадре, ракурс, свет и какие звуки слышны — обычными словами."
    ),
    audience: [
      {
        title: "Бренды и реклама",
        text: "Вертикальные имиджевые ролики для сторис без съёмочной группы и монтажа.",
        userMessage:
          "Крупный план: рука наливает горячий кофе в белую чашку, поднимается пар, тёплый утренний свет, 9:16",
        aiReply: "**Ролик 9:16** · кофе льётся в чашку",
        sample: {
          src: "/images/model-landings/flux-3-1-video/coffee-pour.webp",
          alt: "Кадр из вертикального ролика: кофе льётся из стеклянного кофейника в белую чашку на деревянном столе в тёплом свете",
          width: 704,
          height: 1280,
          video: {
            src: "/videos/model-landings/flux-3-1-video/coffee-pour.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Дизайнеры и арт-директора",
        text: "Атмосферные заставки и макро-сцены с продуманным светом — для презентаций и мудбордов.",
        userMessage:
          "Замедленная макросъёмка: капля синих чернил падает в воду и распускается облаком, тёмный фон",
        aiReply: "**Сцена** · чернила в воде, слоу-мо",
        sample: {
          src: "/images/model-landings/flux-3-1-video/ink-drop-macro.webp",
          alt: "Кадр из ролика: облако синих и фиолетовых чернил расходится в воде на чёрном фоне",
          width: 1280,
          height: 704,
          video: {
            src: "/videos/model-landings/flux-3-1-video/ink-drop-macro.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Авторы контента",
        text: "Фоновые видео и вставки с природой — со звуком, без поиска по стокам.",
        userMessage:
          "Гигантская бирюзовая волна на закате, сёрфер мчится внутри трубы, брызги искрятся золотом, 16:9",
        aiReply: "**Ролик** · сёрфер в трубе волны",
        sample: {
          src: "/images/model-landings/flux-3-1-video/surfer-wave.webp",
          alt: "Кадр из ролика: сёрфер мчится внутри бирюзовой волны в закатном свете",
          width: 1280,
          height: 704,
          video: {
            src: "/videos/model-landings/flux-3-1-video/surfer-wave.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Flux 3.1 Video?",
        answer:
          "Flux 3.1 Video — видеомодель Black Forest Labs, обновление после Flux 3 Video. Она создаёт ролики со звуком по текстовому описанию или из загруженного изображения. В GIPITI доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Какой длины и в каком формате получаются ролики?",
        answer:
          "5 или 10 секунд. Ролик по тексту — в формате 16:9 (1280 × 704) или 9:16 (704 × 1280); ролик из картинки сохраняет её пропорции. Длительность и формат выбираются в настройках чата.",
      },
      {
        question: "Есть ли в ролике звук?",
        answer:
          "Да, модель всегда создаёт звуковую дорожку вместе с видео, отключить её нельзя. Короткие ролики на этой странице воспроизводятся без звука, а в чате готовое видео приходит со звуком.",
      },
      {
        question: "Можно ли сделать ролик из своей картинки?",
        answer:
          "Да. Прикрепите изображение и опишите движение — модель оживит кадр. Без вложения она сгенерирует видео по одному текстовому описанию.",
      },
      {
        question: "Чем Flux 3.1 Video отличается от Flux 3 Video?",
        answer:
          "Это более новая версия той же видеолинейки Black Forest Labs. Flux 3 Video остаётся в GIPITI — запустите один запрос на обеих моделях и сравните результат.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Flux 3 Video", tag: "Видео", slug: FLUX_VIDEO_SLUG },
      { name: "Flux 3.1 Image", tag: "Изображения", slug: FLUX_31_IMAGE_SLUG },
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: FLUX_VIDEO_SLUG,
    updatedAt: "2026-12-31",
    modelId: "flux-3-video",
    name: "Flux 3 Video",
    vendor: "Black Forest Labs",
    accent: "teal",
    badge: "Black Forest Labs · Предыдущее поколение · Видео",
    h1Top: "Flux 3 Video —",
    h1Gradient: "видеомодель Black Forest Labs",
    sub: `Предыдущая видеомодель авторов Flux осталась в GIPITI — ролики со звуком по описанию или из готового изображения, с фирменной картинкой Black Forest Labs. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Flux 3 Video",
    metaTitle: "Flux 3 Video — нейросеть для генерации видео | GIPITI",
    metaDescription:
      "Flux 3 Video в GIPITI — генерация видео со звуком по тексту или из изображения от Black Forest Labs. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Длинный красный поезд быстро проносится слева направо вдоль бирюзового горного озера на рассвете, камера летит рядом, отражение в воде, 21:9",
      aiIntro: "Готово — **широкий кадр** на рассвете:",
      aspect: "16:9",
      resultCaption: "Поезд у горного озера · рассвет, 21:9",
      resultMeta: "5 секунд · 21:9 · со звуком",
      sample: {
        src: "/images/model-landings/flux-3-video/lake-train.webp",
        alt: "Кадр из ролика: красный поезд мчится вдоль бирюзового горного озера на рассвете",
        width: 1280,
        height: 540,
        video: {
          src: "/videos/model-landings/flux-3-video/lake-train.mp4",
          type: "video/mp4",
        },
      },
    },
    benefits: [
      {
        icon: "sparkles",
        title: "Фирменная картинка Flux",
        text: "Flux 3 обучалась на изображениях, видео и звуке разом — отсюда узнаваемая работа со светом и фактурой, за которую ценят модели Black Forest Labs.",
      },
      {
        icon: "image",
        title: "По тексту или из картинки",
        text: "Опишите сцену словами — или прикрепите изображение, и модель оживит его. Работают оба сценария, выбирать заранее не нужно.",
      },
      {
        icon: "ratio",
        title: "Шесть форматов, 5 или 10 секунд",
        text: "От вертикального 9:16 под сторис до широкого 21:9 — формат и длительность выбираются прямо в чате.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps("Flux 3 Video"),
    audience: [
      {
        title: "Дизайнеры и арт-директора",
        text: "Атмосферные ролики с продуманным светом — для презентаций и мудбордов.",
        userMessage:
          "Густой дым медленно поднимается над чашкой в тёмной комнате, боковой луч света, клубы закручиваются",
        aiReply: "**Сцена** · дым в луче света, тёмная комната",
        sample: {
          src: "/images/model-landings/flux-3-video/smoke-beam.webp",
          alt: "Кадр из ролика: дым поднимается над белой чашкой в тёмной комнате",
          width: 1280,
          height: 704,
          video: {
            src: "/videos/model-landings/flux-3-video/smoke-beam.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Бренды и реклама",
        text: "Короткие имиджевые ролики без съёмочной группы и монтажа.",
        userMessage:
          "Крупная капля падает в воду, замедленная съёмка, корона брызг, цветной контровой свет, 16:9",
        aiReply: "**Ролик** · корона брызг, слоу-мо",
        sample: {
          src: "/images/model-landings/flux-3-video/drop-crown.webp",
          alt: "Кадр из ролика: корона брызг от капли на воде в синем и пурпурном свете",
          width: 1280,
          height: 704,
          video: {
            src: "/videos/model-landings/flux-3-video/drop-crown.mp4",
            type: "video/mp4",
          },
        },
      },
      {
        title: "Авторы контента",
        text: "Оживить готовый кадр: движение, атмосфера и звук поверх вашей картинки.",
        userMessage:
          "Оживи этот кадр: клубы тумана плывут между деревьями, взлетает стая птиц, камера идёт по тропе 📎 forest.jpg",
        aiReply: "**Кадр ожил** · туман, лучи и стая птиц",
        sample: {
          src: "/images/model-landings/flux-3-video/misty-forest.webp",
          alt: "Кадр из ролика: сосновый лес на рассвете, между стволами плывёт туман",
          width: 960,
          height: 960,
          video: {
            src: "/videos/model-landings/flux-3-video/misty-forest.mp4",
            type: "video/mp4",
          },
        },
      },
    ],
    faq: [
      {
        question: "Что такое Flux 3 Video?",
        answer:
          "Flux 3 Video — видеомодель Black Forest Labs, авторов серии Flux. Новее — Flux 3.1 Video, она тоже остаётся в GIPITI. Модель создаёт ролики со звуком по текстовому описанию или из загруженного изображения, доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Можно ли сделать ролик из своей картинки?",
        answer:
          "Да. Прикрепите изображение и опишите движение — модель оживит кадр. Без вложения она сгенерирует видео по одному текстовому описанию.",
      },
      {
        question: "Чем Flux 3 Video отличается от Veo 3.1?",
        answer:
          "Flux 3 ближе к визуальному языку серии Flux: свет, фактура и атмосфера кадра. Veo 3.1 сильнее в сложных сценах с речью. Обе модели доступны в GIPITI — попробуйте на своей задаче.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      { name: "Flux 3.1 Video", tag: "Видео", slug: FLUX_31_VIDEO_SLUG },
    ]),
  },
];
