/**
 * Landings for the Google video models: Gemini Omni 1.2 Flash and Veo 3.1.
 *
 * Veo claims follow the registry: 4/6/8-second clips in 16:9 or 9:16, 720p or
 * 1080p (1080p forces the 8-second length). Omni is a language model that
 * answers with a video: 4 or 8 seconds, 16:9 or 9:16, length and shape set by
 * the app, and an attached image keeps its own proportions.
 */

import { NEW_USER_BONUS_SHORT_RU } from "@/lib/marketing/landing-content";
import { buildChips, buildVideoSteps, sharedMediaFaq } from "./media-shared";
import {
  FLUX_31_VIDEO_SLUG,
  FLUX_VIDEO_SLUG,
  GEMINI_OMNI_12_FLASH_SLUG,
  GROK_IMAGINE_VIDEO_SLUG,
  HAPPYWAN_PRIME_SLUG,
  KLING_30_SLUG,
  NANO_BANANA_3_SLUG,
  SEEDANCE_26_SLUG,
  VEO_SLUG,
  vpnBenefit,
} from "./shared";
import type { ModelLanding } from "./types";

const clip = (name: string) => ({
  src: `/videos/model-landings/${GEMINI_OMNI_12_FLASH_SLUG}/${name}.mp4`,
  type: "video/mp4" as const,
});

export const googleVideoLandings: ModelLanding[] = [
  {
    kind: "video",
    slug: GEMINI_OMNI_12_FLASH_SLUG,
    updatedAt: "2026-12-31",
    modelId: "gemini-omni-1.2-flash",
    name: "Gemini Omni 1.2 Flash",
    vendor: "Google",
    accent: "blue",
    badge: "Google · Новинка · Видео",
    h1Top: "Gemini Omni 1.2 Flash —",
    h1Gradient: "языковая модель Google, которая отвечает видео",
    sub: `Модель Google из семейства Gemini, Gemini Omni 1.2 Flash (Джемини), уже в GIPITI — вместо текста она отвечает видео: ролики на 4 или 8 секунд со звуком по описанию или из вашей картинки. Без VPN, на русском, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Gemini Omni 1.2 Flash",
    metaTitle: "Gemini Omni 1.2 Flash — нейросеть Google для видео | GIPITI",
    metaDescription:
      "Gemini Omni 1.2 Flash (Джемини) в GIPITI — модель Google, которая отвечает видео со звуком по тексту или картинке: 4 или 8 секунд, 16:9 и 9:16. Без VPN, оплата картами РФ.",
    heroMedia: {
      userMessage:
        "Ролик на 4 секунды: маяк на скалистом берегу в сумерках, волны бьются о камни, луч света скользит по морю, шум прибоя, 16:9",
      aiIntro: "Готово — **4 секунды** со звуком прибоя:",
      aspect: "16:9",
      resultCaption: "Маяк в сумерках · волны и луч света",
      resultMeta: "4 секунды · 16:9 · 1280 × 720 · со звуком",
      sample: {
        src: "/images/model-landings/gemini-omni-1-2-flash/lighthouse-dusk.webp",
        alt: "Кадр из ролика: белый маяк с горящим фонарём на скалистом берегу в сумерках, о камни бьются волны, луч света идёт над морем",
        width: 1280,
        height: 720,
        video: clip("lighthouse-dusk"),
      },
    },
    benefits: [
      {
        icon: "video",
        title: "Языковая модель, которая отвечает видео",
        text: "Omni — модель из семейства Gemini: вы пишете запрос обычным текстом, а в ответ приходит готовый ролик, а не текст. Работает прямо в чате GIPITI.",
      },
      {
        icon: "volume",
        title: "Звук вместе с картинкой",
        text: "Шум прибоя, звуки кофейни, птицы на лугу — звуковая дорожка создаётся вместе с видео. Размер кадра 1280 × 720, у вертикального ролика 720 × 1280.",
      },
      {
        icon: "ratio",
        title: "4 или 8 секунд, 16:9 или 9:16",
        text: "Длительность и формат выбираются в настройках чата, и приложение задаёт их модели само. Если прикрепить картинку, формат не навязывается: ролик повторяет её пропорции.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps(
      "Gemini Omni 1.2 Flash",
      "Что происходит в кадре, ракурс, свет и какие звуки слышны — обычными словами. Длительность и формат выберите в настройках."
    ),
    audience: [
      {
        title: "Кофейни и рестораны",
        text: "Вертикальные ролики для сторис и Reels: процесс, пар, звуки кухни.",
        userMessage:
          "Крупный план: бариста наливает молоко в эспрессо и рисует листок на латте, звуки кофейни, 9:16, 8 секунд",
        aiReply: "**Ролик 9:16** · латте-арт крупным планом",
        sample: {
          src: "/images/model-landings/gemini-omni-1-2-flash/latte-art-pour.webp",
          alt: "Кадр из вертикального ролика: молоко из питчера рисует узор листка на кофе в тёмной чашке на деревянной стойке кофейни",
          width: 720,
          height: 1280,
          video: clip("latte-art-pour"),
        },
      },
      {
        title: "Путешествия и туризм",
        text: "Широкие панорамные кадры для заставок, презентаций и роликов о местах.",
        userMessage:
          "Съёмка с дрона: скольжение над осенним лесом в красном и золотом и извилистой рекой, мягкий утренний свет, 16:9",
        aiReply: "**Ролик 16:9** · осенний лес и река сверху",
        sample: {
          src: "/images/model-landings/gemini-omni-1-2-flash/autumn-river-drone.webp",
          alt: "Кадр из ролика: вид сверху на извилистую реку среди леса с красными и золотыми осенними листьями, в воздухе летят листья",
          width: 1280,
          height: 720,
          video: clip("autumn-river-drone"),
        },
      },
      {
        title: "Авторы и блогеры",
        text: "Тёплые вертикальные сцены для Shorts и сторис — со звуком и без съёмки.",
        userMessage:
          "Ребёнок дует на одуванчик на солнечном лугу, пушинки медленно разлетаются, пение птиц, 9:16",
        aiReply: "**Ролик 9:16** · одуванчик и летящие пушинки",
        sample: {
          src: "/images/model-landings/gemini-omni-1-2-flash/dandelion-blow.webp",
          alt: "Кадр из вертикального ролика: мальчик в светлом свитере дует на одуванчик на солнечном лугу, пушинки разлетаются",
          width: 720,
          height: 1280,
          video: clip("dandelion-blow"),
        },
      },
    ],
    faq: [
      {
        question: "Что такое Gemini Omni 1.2 Flash?",
        answer:
          "Gemini Omni 1.2 Flash — языковая модель Google, которая в ответ на запрос возвращает видео. В GIPITI она доступна без VPN, с промптом на русском и оплатой российскими картами.",
      },
      {
        question: "Какой длины и формата получаются ролики?",
        answer:
          "4 или 8 секунд, формат 16:9 (1280 × 720) или 9:16 (720 × 1280). Длительность и формат выбираются в настройках чата, приложение само передаёт их модели.",
      },
      {
        question: "Можно ли сделать ролик из своей картинки?",
        answer:
          "Да. Прикрепите картинку в формате JPEG, PNG или WebP и опишите движение: ролик повторит её пропорции, формат при этом не навязывается.",
      },
      {
        question: "Сколько ждать готовый ролик?",
        answer:
          "В наших пробах четырёх- и восьмисекундные ролики были готовы меньше чем за минуту.",
      },
      {
        question: "Есть ли в ролике звук?",
        answer:
          "Да, звуковая дорожка создаётся вместе с видео. Короткие ролики на этой странице воспроизводятся без звука, а в чате готовое видео приходит со звуком.",
      },
      {
        question: "Как оплачивается генерация ролика?",
        answer:
          "Оплата по объёму сгенерированного видео: стоимость списывается с баланса после того, как ролик готов.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Veo 3.1", tag: "Видео", slug: VEO_SLUG },
      { name: "Flux 3.1 Video", tag: "Видео", slug: FLUX_31_VIDEO_SLUG },
      { name: "HappyWan Prime", tag: "Видео", slug: HAPPYWAN_PRIME_SLUG },
      { name: "Nano Banana 3", tag: "Изображения", slug: NANO_BANANA_3_SLUG },
    ]),
  },
  {
    kind: "video",
    slug: VEO_SLUG,
    updatedAt: "2026-12-22",
    modelId: "veo-3.1",
    name: "Veo 3.1",
    vendor: "Google",
    accent: "teal",
    badge: "Google · Видео со звуком · Видео",
    h1Top: "Veo 3.1 —",
    h1Gradient: "нейросеть для видео со звуком",
    sub: `Флагманская видеомодель Google уже в GIPITI — кинематографичные ролики со звуком по описанию на русском или из вашей картинки. Без VPN, с оплатой российскими картами. ${NEW_USER_BONUS_SHORT_RU}.`,
    ctaMain: "Попробовать Veo 3.1",
    metaTitle: "Veo 3.1 — нейросеть для генерации видео со звуком | GIPITI",
    metaDescription:
      "Veo 3.1 в GIPITI — генерация видео со звуком по текстовому описанию или из изображения, до 8 секунд в 1080p. Без VPN, на русском, оплата российскими картами.",
    heroMedia: {
      userMessage:
        "Сделай ролик: волны накатывают на галечный пляж на рассвете, шум прибоя, 16:9",
      aiIntro: "Ролик готов — **со звуком прибоя**:",
      aspect: "16:9",
      resultCaption: "Волны на галечном пляже · рассвет, шум прибоя",
      resultMeta: "8 секунд · 1080p · 16:9 · со звуком",
    },
    benefits: [
      {
        icon: "volume",
        title: "Видео сразу со звуком",
        text: "Veo генерирует звуковую дорожку вместе с картинкой: шум среды, эффекты и речь — отдельно озвучивать ролик не нужно.",
      },
      {
        icon: "video",
        title: "Кинематографичное качество",
        text: "Плавное движение камеры, естественный свет и правдоподобная физика — ролики выглядят снятыми, а не собранными из кадров.",
      },
      {
        icon: "image",
        title: "Оживляет вашу картинку",
        text: "Прикрепите изображение и опишите движение — Veo сделает из статичного кадра короткий ролик.",
      },
      vpnBenefit,
    ],
    steps: buildVideoSteps("Veo 3.1"),
    audience: [
      {
        title: "Маркетологи",
        text: "Короткие рекламные ролики для соцсетей — без съёмки и монтажа.",
        userMessage:
          "Ролик для сторис: чашка кофе на столе, пар, утренний свет, 9:16",
        aiReply: "**Ролик 9:16** · чашка кофе, пар, утренний свет",
      },
      {
        title: "SMM и авторы каналов",
        text: "Заставки, переходы и фоновые видео под посты — в нужной ориентации.",
        userMessage:
          "Заставка для канала: неоновая надпись загорается в темноте",
        aiReply: "**Заставка** · неоновая надпись загорается в темноте",
      },
      {
        title: "Продуктовые команды",
        text: "Быстрые концепты видео до того, как заказывать продакшн.",
        userMessage:
          "Покажи, как приложение открывается на телефоне в руке, крупный план",
        aiReply: "**Концепт** · телефон в руке, крупный план",
      },
    ],
    faq: [
      {
        question: "Что такое Veo 3.1?",
        answer:
          "Veo 3.1 — флагманская модель Google для генерации видео. Она создаёт короткие ролики со звуком по текстовому описанию или из загруженного изображения. В GIPITI она доступна без VPN и с оплатой российскими картами.",
      },
      {
        question: "Какой длины получаются ролики?",
        answer:
          "От 4 до 8 секунд — длительность выбирается прямо в чате. В разрешении 1080p доступен восьмисекундный вариант; для более коротких клипов используйте 720p.",
      },
      {
        question: "Можно ли сделать видео из своей фотографии?",
        answer:
          "Да. Прикрепите изображение и опишите, что должно происходить в кадре — модель оживит картинку и добавит движение.",
      },
      ...sharedMediaFaq,
    ],
    otherModels: buildChips([
      { name: "Kling 3.0", tag: "Видео", slug: KLING_30_SLUG },
      {
        name: "Gemini Omni 1.2 Flash",
        tag: "Видео",
        slug: GEMINI_OMNI_12_FLASH_SLUG,
      },
      { name: "Flux 3 Video", tag: "Видео", slug: FLUX_VIDEO_SLUG },
      { name: "Seedance 2.6", tag: "Видео", slug: SEEDANCE_26_SLUG },
      {
        name: "Grok Imagine Video",
        tag: "Видео",
        slug: GROK_IMAGINE_VIDEO_SLUG,
      },
    ]),
  },
];
