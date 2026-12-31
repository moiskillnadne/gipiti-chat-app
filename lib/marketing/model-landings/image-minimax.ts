/**
 * Landing for MiniMax H3 Image.
 *
 * Registry facts the copy follows: three formats (1:1, 16:9, 9:16), each at
 * about 2 megapixels (1440 × 1440, 1920 × 1080, 1080 × 1920), and an image
 * input for edits. No quality picker and no styles.
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import { buildChips, buildImageSteps, sharedMediaFaq } from "./media-shared";
import {
  FLUX_31_IMAGE_SLUG,
  GPT_IMAGE_26_SUNBURST_SLUG,
  MAI_IMAGE_27_SLUG,
  MINIMAX_H3_IMAGE_SLUG,
  NANO_BANANA_3_SLUG,
  vpnBenefit,
} from "./shared";
import type { ModelLanding } from "./types";

export const minimaxImageLandings: ModelLanding[] = [
  {
    kind: "image",
    slug: MINIMAX_H3_IMAGE_SLUG,
    updatedAt: "2026-12-11",
    modelId: "minimax-h3-image",
    name: "MiniMax H3 Image",
    vendor: "MiniMax",
    accent: "blue",
    badge: "MiniMax · Высокая детализация · Изображения",
    h1Top: "MiniMax H3 Image —",
    h1Gradient: "детальные кадры около 2 Мп",
    sub: `Модель изображений MiniMax уже в GIPITI — рисует по описанию на русском и правит ваши картинки, отдавая кадр около 2 мегапикселей: мелкие детали, фактуры и свет остаются чёткими. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать MiniMax H3 Image",
    metaTitle: "MiniMax H3 Image — детальная нейросеть для картинок | GIPITI",
    metaDescription:
      "MiniMax H3 Image в GIPITI — генерация и правка изображений около 2 мегапикселей, форматы 1:1, 16:9 и 9:16, промпт на русском. Без VPN, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Макрофотография механизма старинных часов: латунные шестерни, рубиновые камни, гравировка, студийный свет, 16:9",
      aiIntro: "Готово — **16:9, около 2 Мп**. Могу сменить свет или ракурс:",
      aspect: "16:9",
      resultCaption: "Механизм часов · латунь, рубины, гравировка",
      resultMeta: "1920 × 1080 · 16:9",
      sample: {
        src: "/images/model-landings/minimax-h3-image/watch-movement-macro.webp",
        alt: "Макрофотография часового механизма: латунные шестерни с гравировкой, красные рубиновые камни и синие стальные детали — изображение, созданное MiniMax H3 Image в GIPITI",
        width: 1280,
        height: 720,
      },
    },
    benefits: [
      {
        icon: "image",
        title: "Около 2 мегапикселей в каждом кадре",
        text: "Модель отдаёт кадр крупнее, чем лёгкие генераторы: на гравировке, текстуре ткани и мелких предметах остаётся резкость — кадра хватает для сайта, презентации и экрана Full HD.",
      },
      {
        icon: "ratio",
        title: "Три формата кадра",
        text: "Квадрат 1440 × 1440, горизонтальный 1920 × 1080 и вертикальный 1080 × 1920 — выбираются перед генерацией, под сайт, презентацию или сторис.",
      },
      {
        icon: "wand",
        title: "Правки по вашей картинке",
        text: "Прикрепите изображение и опишите, что изменить: фон, цвет, деталь. Новая версия приходит в том же чате.",
      },
      vpnBenefit,
    ],
    steps: buildImageSteps(
      "MiniMax H3 Image",
      "Опишите сцену, материалы и свет, выберите формат — или прикрепите изображение и скажите, что в нём изменить."
    ),
    audience: [
      {
        title: "Рекламодатели и бренды",
        text: "Предметные кадры для карточек, баннеров и каталогов — с чистыми материалами и мягкими тенями.",
        userMessage:
          "Рекламное фото: три матовых стеклянных флакона на мраморном подиуме, сухоцветы в керамической вазе, пастельный беж, без надписей",
        aiReply: "**Предметный кадр 1:1** · флаконы на мраморе",
        sample: {
          src: "/images/model-landings/minimax-h3-image/skincare-podium.webp",
          alt: "Матовые стеклянные флакон, баночка крема и флакончик с золотистыми крышками на мраморном подиуме рядом с вазой с сухоцветами",
          width: 900,
          height: 900,
        },
      },
      {
        title: "Архитекторы и визуализаторы",
        text: "Атмосферные визуализации экстерьера для презентации идеи заказчику.",
        userMessage:
          "Визуализация: двухэтажный дом со стеклянными стенами и деревянной отделкой среди сосен на закате, отражение в пруду, 16:9",
        aiReply: "**Экстерьер 16:9** · дом у пруда на закате",
        sample: {
          src: "/images/model-landings/minimax-h3-image/house-at-sunset.webp",
          alt: "Современный двухэтажный дом со стеклянными стенами и деревянной отделкой среди сосен на закате, в пруду отражаются тёплые огни",
          width: 900,
          height: 506,
        },
      },
      {
        title: "Блогеры и фотографы",
        text: "Вертикальные жанровые кадры для сторис и Reels, насыщенные деталями.",
        userMessage:
          "Вертикальное фото ночного рынка в узком переулке: бумажные фонарики, пар над лотком, повар подаёт лапшу, дождь, 9:16",
        aiReply: "**Сцена 9:16** · ночной рынок и лапша",
        sample: {
          src: "/images/model-landings/minimax-h3-image/night-noodle-market.webp",
          alt: "Ночной рынок в узком переулке: красные бумажные фонарики, пар над лотком, повар достаёт лапшу, очередь людей в дождевиках",
          width: 600,
          height: 1067,
        },
      },
    ],
    faq: [
      {
        question: "Что такое MiniMax H3 Image?",
        answer:
          "MiniMax H3 Image — модель MiniMax для генерации и редактирования изображений. В GIPITI она доступна без VPN, с промптом на русском и оплатой российскими картами.",
      },
      {
        question: "Какой размер и формат картинки?",
        answer:
          "Формат выбирается перед генерацией: 1:1 (1440 × 1440), 16:9 (1920 × 1080) или 9:16 (1080 × 1920). Во всех трёх вариантах получается около 2 мегапикселей.",
      },
      {
        question: "Можно ли отредактировать свою картинку?",
        answer:
          "Да. Прикрепите изображение и опишите изменения — модель вернёт новую версию кадра в выбранном формате.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Nano Banana 3", tag: "Изображения", slug: NANO_BANANA_3_SLUG },
      { name: "Flux 3.1 Image", tag: "Изображения", slug: FLUX_31_IMAGE_SLUG },
      { name: "MAI-Image 2.7", tag: "Изображения", slug: MAI_IMAGE_27_SLUG },
      {
        name: "GPT Image 2.6 Sunburst",
        tag: "Изображения",
        slug: GPT_IMAGE_26_SUNBURST_SLUG,
      },
    ]),
  },
];
