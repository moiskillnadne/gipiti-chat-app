import {
  mediaHistoryFaq,
  promptLanguageFaq,
} from "@/lib/marketing/model-landings/media-shared";
import { priceFaq, vpnFaq } from "@/lib/marketing/model-landings/shared";
import { TASK_LANDING_PATHS } from "@/lib/marketing/task-landing-links";

import { getTaskSample } from "./samples";
import { BONUS_SENTENCE, signUpStep } from "./shared";
import type { TaskLanding } from "./types";

export const videoTaskLanding: TaskLanding = {
  id: "video",
  path: TASK_LANDING_PATHS.video,
  updatedAt: "2026-12-31",
  name: "Создание видео",
  teaser: "Ролик по описанию или из картинки",
  metaTitle: "Нейросеть для создания видео по тексту и картинке | GIPITI",
  metaDescription:
    "Нейросеть для создания видео в GIPITI: короткие ролики по описанию на русском или из картинки. Kling, Seedance, Veo и другие модели. Карта не нужна.",
  h1: "Нейросеть для создания видео по тексту или картинке",
  lead: `Опишите сцену словами или приложите картинку и получите короткий ролик, который можно скачать. ${BONUS_SENTENCE}`,
  ctaLabel: "Создать видео",
  heroMedia: {
    kind: "result",
    result: getTaskSample("kling-4-5", "white-horse-snow"),
  },
  steps: [
    signUpStep,
    {
      title: "Выберите модель и опишите сцену",
      text: "Что в кадре, что происходит, как движется камера и что слышно. Формат и длительность выбираются в настройках модели.",
    },
    {
      title: "Скачайте ролик",
      text: "Готовое видео появится в чате: ждать от минуты до нескольких минут, иногда быстрее, в зависимости от модели.",
    },
  ],
  examples: {
    title: "Что получается",
    lead: "Настоящие ролики моделей из GIPITI и запросы, по которым они сделаны. На странице они идут без звука.",
    pairs: [],
    results: [
      getTaskSample("kling-4-5", "potter-vase"),
      getTaskSample("seedance-2-6", "sailing-ship-storm"),
      getTaskSample("meta-muse-video-2-0", "tram-rainy-evening"),
    ],
    requests: [],
  },
  benefitsTitle: "Что важно знать",
  benefits: [
    {
      title: "По тексту или из картинки",
      text: "Многие модели принимают одну картинку и добавляют ей движение. Некоторые работают только по тексту.",
    },
    {
      title: "Короткие ролики",
      text: "От 4 до 12 секунд за один запуск. Длинное видео собирают из нескольких роликов в видеоредакторе.",
    },
    {
      title: "Горизонтально и вертикально",
      text: "16:9 для сайта и презентаций, 9:16 для ленты и сторис. Остальные форматы зависят от модели.",
    },
    {
      title: "Звук",
      text: "Kling 4.5, Seedance 2.6 и Meta Muse Video 2.0 создают звуки сцены вместе с картинкой.",
    },
  ],
  modelsTitle: "Модели для видео",
  modelsLead:
    "Клинг (Kling), Сиданс (Seedance), Veo от Google и другие — в одном чате и с одного баланса.",
  models: [
    { slug: "kling-4-5", note: "Из текста и фото, до 1080p" },
    { slug: "seedance-2-6", note: "Сцены с движением камеры" },
    { slug: "veo-3-1", note: "От Google, до 8 секунд в 1080p" },
    { slug: "meta-muse-video-2-0", note: "Готов меньше чем за минуту" },
    { slug: "grok-imagine-video", note: "От xAI, до 12 секунд" },
  ],
  catalogHref: "/models/video-generation",
  price: {
    lead: "Цена ролика списывается с баланса: она зависит от модели, длительности и качества. Если генерация не получилась, деньги не списываются.",
    rows: ["kling-clip"],
  },
  faq: [
    {
      question: "Можно ли сделать видео только по тексту?",
      answer:
        "Да. Опишите сцену, и модель снимет ролик без исходных картинок. Если картинка есть, выберите модель, которая принимает изображение.",
    },
    {
      question: "Какой длины получается видео?",
      answer:
        "Один запуск — один короткий ролик от 4 до 12 секунд, в зависимости от модели и настроек.",
    },
    {
      question: "Сколько ждать?",
      answer:
        "От минуты до нескольких минут, иногда быстрее: зависит от модели, длительности и качества.",
    },
    mediaHistoryFaq,
    promptLanguageFaq,
    priceFaq,
    vpnFaq,
  ],
  finalTitle: "Снимите первый ролик",
};
